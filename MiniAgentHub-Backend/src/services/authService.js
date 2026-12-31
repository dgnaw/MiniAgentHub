const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const speakeasy = require('speakeasy');
const QRCode = require('qrcode');
const AppError = require('../utils/AppError');

const { User, Role, Group, Permission } = require('../models');
const cacheHelper = require('../utils/cacheHelper');
const { emailQueue } = require('../config/queue');
const auditService = require('./auditService');
const { encrypt, decrypt } = require('../utils/cryptoHelper');

const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MINUTES = 15;
const RESET_CODE_TTL_SECONDS = 15 * 60;
const STRONG_PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

// In-memory fallbacks when Redis is unavailable
const memoryResetCodes = new Map();
const memoryPending2FA = new Map();
const memoryUsed2FATokens = new Map();
const PENDING_2FA_TTL_SECONDS = 10 * 60;
const TEMP_2FA_TTL_SECONDS = 5 * 60;

const hashToken = (rawToken) => {
    return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
};

const timingSafeCompareHex = (a, b) => {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
        return false;
    }
    try {
        return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
    } catch {
        return false;
    }
};

const storeResetCodeHash = async (normalizedEmail, codeHash) => {
    const redisKey = `pwdreset:${normalizedEmail}`;
    await cacheHelper.setex(redisKey, RESET_CODE_TTL_SECONDS, codeHash);
    memoryResetCodes.set(normalizedEmail, {
        hash: codeHash,
        expiresAt: Date.now() + RESET_CODE_TTL_SECONDS * 1000
    });
};

const getResetCodeHash = async (normalizedEmail) => {
    const redisKey = `pwdreset:${normalizedEmail}`;
    const fromRedis = await cacheHelper.get(redisKey);
    if (fromRedis) return fromRedis;

    const mem = memoryResetCodes.get(normalizedEmail);
    if (!mem) return null;
    if (mem.expiresAt <= Date.now()) {
        memoryResetCodes.delete(normalizedEmail);
        return null;
    }
    return mem.hash;
};

const deleteResetCodeHash = async (normalizedEmail) => {
    const redisKey = `pwdreset:${normalizedEmail}`;
    await cacheHelper.del(redisKey);
    memoryResetCodes.delete(normalizedEmail);
};

const issueAuthSession = async (user) => {
    if (!process.env.JWT_SECRET) {
        console.error('Error: JWT_SECRET not configured in .env file');
        throw new AppError('server.configError', 'INTERNAL_ERROR');
    }

    const roleName = user?.Role?.name || 'User';

    const payload = {
        id: user.id,
        email: user.email,
        role_id: user.role_id,
        role_name: roleName
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '1h' });
    const refreshSecret = process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET;
    const refreshToken = jwt.sign({ id: user.id, jti: crypto.randomUUID() }, refreshSecret, { expiresIn: '7d' });

    user.refresh_token = hashToken(refreshToken);

    const [rolewithPerms, userWithGroups] = await Promise.all([
        Role.findByPk(user.role_id, {
            include: [{ model: Permission }]
        }),
        User.findByPk(user.id, {
            include: [{
                model: Group,
                include: [{ model: Permission }]
            }]
        }),
        user.save()
    ]);

    const rolePermissions = rolewithPerms?.Permissions?.map(p => p.permission_key) || [];
    const groupPermissions = userWithGroups?.Groups?.flatMap(g => g.Permissions?.map(p => p.permission_key) || []) || [];
    const permissions = [...new Set([...rolePermissions, ...groupPermissions])];

    return {
        token,
        refreshToken,
        user: {
            id: user.id,
            email: user.email,
            full_name: user.full_name,
            phone: user.phone,
            address: user.address,
            role: roleName,
            role_id: user.role_id,
            two_factor_enabled: Boolean(user.two_factor_enabled)
        },
        permissions,
        must_change_password: user.is_first_login
    };
};

const loginUser = async (email, password, req = null) => {
    const user = await User.findOne({ 
        where: { email },
        include: [{ model: Role, as: 'Role'}] 
    });

    if (!user) {
        await auditService.log({ req, userEmail: email, action: 'LOGIN_FAILED', targetType: 'User', status: 'FAILED', details: { reason: 'user_not_found' } });
        throw new AppError('auth.invalidCredentials', 'UNAUTHORIZED');
    }

    if (!user.is_active) {
        await auditService.log({ req, userId: user.id, userEmail: user.email, action: 'LOGIN_FAILED', targetType: 'User', targetId: user.id, status: 'FAILED', details: { reason: 'account_inactive' } });
        throw new AppError('auth.accountLocked', 'FORBIDDEN');
    }

    if (user.locked_until && new Date(user.locked_until) > new Date()) {
        const remainingMin = Math.ceil((new Date(user.locked_until) - new Date()) / 60000);
        await auditService.log({ req, userId: user.id, userEmail: user.email, action: 'LOGIN_FAILED', targetType: 'User', targetId: user.id, status: 'FAILED', details: { reason: 'account_temp_locked', remainingMin } });
        throw new AppError(`Tài khoản đang bị tạm khóa do nhập sai mật khẩu quá ${MAX_FAILED_LOGINS} lần. Vui lòng thử lại sau ${remainingMin} phút.`, 'FORBIDDEN');
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
        const nextFails = (user.failed_login_attempts || 0) + 1;
        user.failed_login_attempts = nextFails;
        if (nextFails >= MAX_FAILED_LOGINS) {
            user.locked_until = new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000);
            await user.save();
            await auditService.log({ req, userId: user.id, userEmail: user.email, action: 'ACCOUNT_LOCKED', targetType: 'User', targetId: user.id, status: 'FAILED', details: { failedAttempts: nextFails, lockoutMinutes: LOCKOUT_MINUTES } });
            throw new AppError(`Bạn đã nhập sai mật khẩu ${MAX_FAILED_LOGINS} lần liên tiếp. Tài khoản bị tạm khóa ${LOCKOUT_MINUTES} phút.`, 'FORBIDDEN');
        }
        await user.save();
        await auditService.log({ req, userId: user.id, userEmail: user.email, action: 'LOGIN_FAILED', targetType: 'User', targetId: user.id, status: 'FAILED', details: { failedAttempts: nextFails } });
        throw new AppError('auth.invalidCredentials', 'UNAUTHORIZED');
    }

    if (user.failed_login_attempts > 0 || user.locked_until) {
        user.failed_login_attempts = 0;
        user.locked_until = null;
    }

    if (!process.env.JWT_SECRET) {
        console.error('Error: JWT_SECRET not configured in .env file');
        throw new AppError('server.configError', 'INTERNAL_ERROR');
    }

    if (user.two_factor_enabled && user.two_factor_secret) {
        await user.save();
        const tempToken = jwt.sign(
            { id: user.id, purpose: '2fa_login', jti: crypto.randomUUID() },
            process.env.JWT_SECRET,
            { expiresIn: '5m' }
        );
        return {
            requires_2fa: true,
            tempToken
        };
    }

    return issueAuthSession(user);
};

const setup2FA = async (userId) => {
    const user = await User.findByPk(userId);
    if (!user) {
        throw new AppError('user.notFound', 'NOT_FOUND');
    }
    if (user.two_factor_enabled) {
        throw new AppError('Xác thực 2 bước đã được bật. Vui lòng tắt 2FA trước khi thiết lập lại.', 'BAD_REQUEST');
    }

    const secret = speakeasy.generateSecret({
        name: `MiniAgentHub (${user.email})`,
        issuer: 'MiniAgentHub'
    });

    const encryptedSecret = encrypt(secret.base32);
    await cacheHelper.setex(`2fa_pending:${userId}`, PENDING_2FA_TTL_SECONDS, encryptedSecret);
    memoryPending2FA.set(String(userId), {
        value: encryptedSecret,
        expiresAt: Date.now() + PENDING_2FA_TTL_SECONDS * 1000
    });

    const qrCodeUrl = await QRCode.toDataURL(secret.otpauth_url);
    return {
        qrCodeUrl,
        manualKey: secret.base32
    };
};

const verifyAndEnable2FA = async (userId, otpToken) => {
    const user = await User.findByPk(userId);
    if (!user) {
        throw new AppError('user.notFound', 'NOT_FOUND');
    }

    let encryptedSecret = await cacheHelper.get(`2fa_pending:${userId}`);
    if (!encryptedSecret) {
        const mem = memoryPending2FA.get(String(userId));
        if (mem && mem.expiresAt > Date.now()) {
            encryptedSecret = mem.value;
        } else {
            memoryPending2FA.delete(String(userId));
        }
    }
    if (!encryptedSecret) {
        encryptedSecret = user.two_factor_secret;
    }

    if (!encryptedSecret) {
        throw new AppError('Chưa khởi tạo thiết lập 2FA. Vui lòng tạo mã QR trước.', 'BAD_REQUEST');
    }

    const cleanToken = String(otpToken || '').replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleanToken)) {
        throw new AppError('Mã OTP phải gồm đúng 6 chữ số.', 'BAD_REQUEST');
    }

    const secret = decrypt(encryptedSecret);
    const isValid = speakeasy.totp.verify({
        secret,
        encoding: 'base32',
        token: cleanToken,
        window: 1
    });

    if (!isValid) {
        throw new AppError('Mã OTP không chính xác hoặc đã hết hạn.', 'BAD_REQUEST');
    }

    user.two_factor_secret = encryptedSecret;
    user.two_factor_enabled = true;
    await user.save();

    await cacheHelper.del(`2fa_pending:${userId}`);
    memoryPending2FA.delete(String(userId));

    return { two_factor_enabled: true };
};

const disable2FA = async (userId, password, otpToken) => {
    const user = await User.findByPk(userId);
    if (!user) {
        throw new AppError('user.notFound', 'NOT_FOUND');
    }
    if (!user.two_factor_enabled) {
        throw new AppError('Xác thực 2 bước chưa được bật.', 'BAD_REQUEST');
    }

    const isMatch = await bcrypt.compare(String(password || ''), user.password_hash);
    if (!isMatch) {
        throw new AppError('Mật khẩu hiện tại không chính xác.', 'UNAUTHORIZED');
    }

    const cleanToken = String(otpToken || '').replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleanToken)) {
        throw new AppError('Mã OTP phải gồm đúng 6 chữ số.', 'BAD_REQUEST');
    }

    const secret = decrypt(user.two_factor_secret);
    const isValid = speakeasy.totp.verify({
        secret,
        encoding: 'base32',
        token: cleanToken,
        window: 1
    });

    if (!isValid) {
        throw new AppError('Mã OTP không chính xác hoặc đã hết hạn.', 'BAD_REQUEST');
    }

    user.two_factor_enabled = false;
    user.two_factor_secret = null;
    await user.save();
    return { two_factor_enabled: false };
};

const verify2FALogin = async (tempToken, otpToken, req = null) => {
    if (!tempToken) {
        throw new AppError('Phiên xác thực 2FA không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.', 'UNAUTHORIZED');
    }

    let decoded;
    try {
        decoded = jwt.verify(tempToken, process.env.JWT_SECRET);
    } catch (err) {
        throw new AppError('Phiên xác thực 2FA đã hết hạn. Vui lòng đăng nhập lại.', 'UNAUTHORIZED');
    }

    if (decoded.purpose !== '2fa_login' || !decoded.id) {
        throw new AppError('Token xác thực 2FA không hợp lệ.', 'UNAUTHORIZED');
    }

    const tokenReplayKey = decoded.jti || hashToken(tempToken);
    const alreadyUsed = (await cacheHelper.get(`2fa_used:${tokenReplayKey}`)) ||
        (memoryUsed2FATokens.get(tokenReplayKey) > Date.now());
    if (alreadyUsed) {
        throw new AppError('Phiên xác thực 2FA đã được sử dụng. Vui lòng đăng nhập lại.', 'UNAUTHORIZED');
    }

    const user = await User.findOne({
        where: { id: decoded.id },
        include: [{ model: Role, as: 'Role' }]
    });

    if (!user || !user.is_active || !user.two_factor_enabled || !user.two_factor_secret) {
        throw new AppError('Tài khoản không hợp lệ để xác thực 2FA.', 'UNAUTHORIZED');
    }

    if (user.locked_until && new Date(user.locked_until) > new Date()) {
        const remainingMin = Math.ceil((new Date(user.locked_until) - new Date()) / 60000);
        throw new AppError(`Tài khoản đang bị tạm khóa do nhập sai quá ${MAX_FAILED_LOGINS} lần. Vui lòng thử lại sau ${remainingMin} phút.`, 'FORBIDDEN');
    }

    const cleanToken = String(otpToken || '').replace(/\s+/g, '');
    const secret = decrypt(user.two_factor_secret);
    const isValid = /^\d{6}$/.test(cleanToken) && speakeasy.totp.verify({
        secret,
        encoding: 'base32',
        token: cleanToken,
        window: 1
    });

    if (!isValid) {
        const nextFails = (user.failed_login_attempts || 0) + 1;
        user.failed_login_attempts = nextFails;
        if (nextFails >= MAX_FAILED_LOGINS) {
            user.locked_until = new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000);
        }
        await user.save();

        await auditService.log({
            req,
            userId: user.id,
            userEmail: user.email,
            action: nextFails >= MAX_FAILED_LOGINS ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED',
            targetType: 'User',
            targetId: user.id,
            status: 'FAILED',
            details: { reason: 'invalid_2fa_otp', failedAttempts: nextFails }
        });
        if (nextFails >= MAX_FAILED_LOGINS) {
            throw new AppError(`Bạn đã nhập sai OTP ${MAX_FAILED_LOGINS} lần liên tiếp. Tài khoản bị tạm khóa ${LOCKOUT_MINUTES} phút.`, 'FORBIDDEN');
        }
        throw new AppError('Mã OTP 6 số không chính xác hoặc đã hết hạn.', 'UNAUTHORIZED');
    }

    if (user.failed_login_attempts > 0 || user.locked_until) {
        user.failed_login_attempts = 0;
        user.locked_until = null;
    }

    await cacheHelper.setex(`2fa_used:${tokenReplayKey}`, TEMP_2FA_TTL_SECONDS, '1');
    memoryUsed2FATokens.set(tokenReplayKey, Date.now() + TEMP_2FA_TTL_SECONDS * 1000);

    return issueAuthSession(user);
};

const refreshAccessToken = async (refreshToken) => {
    if (!refreshToken) {
        throw new AppError('auth.refreshTokenMissing', 'UNAUTHORIZED');
    }

    const refreshSecret = process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET;
    let decoded;
    try {
        decoded = jwt.verify(refreshToken, refreshSecret);
    } catch (err) {
        throw new AppError('auth.refreshTokenInvalid', 'FORBIDDEN');
    }

    const user = await User.findOne({
        where: { id: decoded.id },
        include: [{ model: Role }]
    });

    if (!user || !user.refresh_token) {
        throw new AppError('auth.refreshTokenNotFound', 'FORBIDDEN');
    }

    const incomingHash = hashToken(refreshToken);
    const isMatch = timingSafeCompareHex(incomingHash, user.refresh_token);
    if (!isMatch) {
        throw new AppError('auth.refreshTokenInvalid', 'FORBIDDEN');
    }

    if (!user.is_active) {
        throw new AppError('auth.accountLocked', 'FORBIDDEN');
    }

    const payload = {
        id: user.id,
        email: user.email,
        role_id: user.role_id,
        role_name: user.Role ? user.Role.name : 'User'
    };

    const newAccessToken = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '1h' });
    const newRefreshToken = jwt.sign({ id: user.id, jti: crypto.randomUUID() }, refreshSecret, { expiresIn: '7d' });
    user.refresh_token = hashToken(newRefreshToken);
    await user.save();

    return { token: newAccessToken, refreshToken: newRefreshToken };
};

const logoutUser = async (userId, token) => {
    if (!userId) return;

    if (token) {
        try {
            const decoded = jwt.decode(token);
            if (decoded && decoded.exp) {
                const currentTime = Math.floor(Date.now() / 1000);
                const ttl = decoded.exp - currentTime;
                if (ttl > 0) {
                    await cacheHelper.setex(`bl:${token}`, ttl, 'true');
                }
            }
        } catch (error) {
            console.error('Error adding token to blacklist:', error);
        }
    }

    await User.update({refresh_token: null}, {where: {id: userId}});
    return { message: 'auth.logoutSuccess' };
};

const forgotPassword = async (email, lng = 'vi') => {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const user = await User.findOne({ where: { email: normalizedEmail } })
        || await User.findOne({ where: { email: String(email || '').trim() } });

    if (user && user.is_active) {
        const resetCode = crypto.randomBytes(16).toString('hex');
        const codeHash = hashToken(resetCode);

        // Store time-limited single-use reset code WITHOUT overwriting the user's current password
        await storeResetCodeHash(user.email.toLowerCase(), codeHash);

        try {
            await emailQueue.add('resetPasswordEmail', {
                email: user.email,
                full_name: user.full_name,
                password: resetCode,
                lng
            });
        } catch (mailError) {
            console.error('Error queuing reset password email:', mailError);
        }
    }

    return { message: 'auth.newPasswordSent' };
};

const resetPassword = async (email, resetCode, newPassword) => {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const cleanCode = String(resetCode || '').trim();

    if (!normalizedEmail || !cleanCode) {
        throw new AppError('Mã xác nhận không hợp lệ hoặc đã hết hạn.', 'BAD_REQUEST');
    }

    if (!newPassword || !STRONG_PASSWORD_REGEX.test(String(newPassword))) {
        throw new AppError('Mật khẩu mới phải có ít nhất 8 ký tự, gồm ít nhất 1 chữ hoa, 1 chữ thường và 1 chữ số.', 'BAD_REQUEST');
    }

    const storedHash = await getResetCodeHash(normalizedEmail);
    if (!storedHash || !timingSafeCompareHex(hashToken(cleanCode), storedHash)) {
        throw new AppError('Mã xác nhận không chính xác hoặc đã hết hạn.', 'BAD_REQUEST');
    }

    const user = await User.findOne({ where: { email: normalizedEmail } })
        || await User.findOne({ where: { email: String(email || '').trim() } });

    if (!user || !user.is_active) {
        await deleteResetCodeHash(normalizedEmail);
        throw new AppError('auth.invalidCredentials', 'UNAUTHORIZED');
    }

    const salt = await bcrypt.genSalt(10);
    user.password_hash = await bcrypt.hash(String(newPassword), salt);
    user.is_first_login = false;
    user.refresh_token = null;
    user.failed_login_attempts = 0;
    user.locked_until = null;
    await user.save();

    await deleteResetCodeHash(normalizedEmail);

    return { message: 'auth.changePasswordSuccess', userId: user.id, email: user.email };
};

module.exports = {
    loginUser,
    refreshAccessToken,
    logoutUser,
    forgotPassword,
    resetPassword,
    setup2FA,
    verifyAndEnable2FA,
    disable2FA,
    verify2FALogin
};

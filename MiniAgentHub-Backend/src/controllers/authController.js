const authService = require('../services/authService');
const auditService = require('../services/auditService');
const catchAsync = require('../utils/catchAsync');

const setAuthCookies = (res, token, refreshToken) => {
    const isProd = process.env.NODE_ENV === 'production';
    const cookieOptions = {
        httpOnly: true,
        secure: isProd,
        sameSite: 'lax',
        maxAge: 7 * 24 * 60 * 60 * 1000
    };
    res.cookie('agentHub_token', token, cookieOptions);
    if (refreshToken) {
        res.cookie('agentHub_refreshToken', refreshToken, cookieOptions);
    }
};

const login = catchAsync(async (req, res, next) => {
    const { email, password } = req.body;

    const result = await authService.loginUser(email, password, req);

    if (result.requires_2fa) {
        return res.status(200).json({
            requires_2fa: true,
            tempToken: result.tempToken
        });
    }

    await auditService.log({
        req,
        userId: result.user.id,
        userEmail: result.user.email,
        action: 'LOGIN_SUCCESS',
        targetType: 'User',
        targetId: result.user.id
    });

    setAuthCookies(res, result.token, result.refreshToken);

    return res.status(200).json({
        message: req.t('auth.loginSuccess'),
        user: result.user,
        permissions: result.permissions,
        must_change_password: result.must_change_password
    });
});

const verify2FALogin = catchAsync(async (req, res, next) => {
    const { tempToken, token } = req.body;
    const result = await authService.verify2FALogin(tempToken, token, req);

    await auditService.log({
        req,
        userId: result.user.id,
        userEmail: result.user.email,
        action: 'LOGIN_SUCCESS',
        targetType: 'User',
        targetId: result.user.id,
        details: { twoFactor: true }
    });

    setAuthCookies(res, result.token, result.refreshToken);

    return res.status(200).json({
        message: req.t('auth.loginSuccess'),
        user: result.user,
        permissions: result.permissions,
        must_change_password: result.must_change_password
    });
});

const setup2FA = catchAsync(async (req, res, next) => {
    const result = await authService.setup2FA(req.user.id);
    return res.status(200).json(result);
});

const verify2FA = catchAsync(async (req, res, next) => {
    const { token } = req.body;
    const result = await authService.verifyAndEnable2FA(req.user.id, token);
    await auditService.log({
        req,
        action: 'TWO_FACTOR_ENABLED',
        targetType: 'User',
        targetId: req.user.id
    });
    return res.status(200).json(result);
});

const disable2FA = catchAsync(async (req, res, next) => {
    const { password, token } = req.body;
    const result = await authService.disable2FA(req.user.id, password, token);
    await auditService.log({
        req,
        action: 'TWO_FACTOR_DISABLED',
        targetType: 'User',
        targetId: req.user.id
    });
    return res.status(200).json(result);
});

const forgotPassword = catchAsync(async (req, res, next) => {
    const { email } = req.body;
    if (!email) {
        return res.status(400).json({ message: req.t('validation.emailRequired') });
    }

    const result = await authService.forgotPassword(email, req.language);
    return res.status(200).json({ message: req.t(result.message) });
});

const resetPassword = catchAsync(async (req, res, next) => {
    const { email, resetCode, newPassword } = req.body;
    const result = await authService.resetPassword(email, resetCode, newPassword);
    await auditService.log({
        req,
        userId: result.userId,
        userEmail: result.email,
        action: 'PASSWORD_RESET',
        targetType: 'User',
        targetId: result.userId
    });
    return res.status(200).json({ message: req.t(result.message) });
});

const refreshToken = catchAsync(async (req, res, next) => {
    const refreshToken = req.cookies?.agentHub_refreshToken;
    if (!refreshToken) {
        return res.status(401).json({ message: req.t('auth.refreshTokenMissing') });
    }
    
    const result = await authService.refreshAccessToken(refreshToken);

    setAuthCookies(res, result.token, result.refreshToken);

    return res.status(200).json({ message: 'Token refreshed successfully' });
});

const logout = catchAsync(async (req, res, next) => {
    const userId = req.user.id; 
    const token = req.cookies?.agentHub_token;
    const result = await authService.logoutUser(userId, token);
    await auditService.log({ req, action: 'LOGOUT', targetType: 'User', targetId: userId });
    
    const isProd = process.env.NODE_ENV === 'production';
    const clearOptions = {
        httpOnly: true,
        secure: isProd,
        sameSite: 'lax'
    };
    res.clearCookie('agentHub_token', clearOptions);
    res.clearCookie('agentHub_refreshToken', clearOptions);

    return res.status(200).json({ message: req.t(result.message) });
});

module.exports = {
    login,
    refreshToken,
    logout,
    forgotPassword,
    resetPassword,
    setup2FA,
    verify2FA,
    disable2FA,
    verify2FALogin
};

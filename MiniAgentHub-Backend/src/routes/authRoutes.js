const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const authController = require('../controllers/authController');
const { authLimiter, forgotPasswordLimiter } = require('../middleware/rateLimiter');


const handleValidationErrors = (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ message: errors.array()[0].msg });
    }
    next();
};

router.post('/login', authLimiter, [
    body('email')
        .trim()
        .notEmpty().withMessage('Email không được để trống.')
        .isEmail().withMessage('Email không đúng định dạng.'),
    body('password')
        .notEmpty().withMessage('Mật khẩu không được để trống.')
        .isLength({ min: 6 }).withMessage('Mật khẩu phải chứa ít nhất 6 ký tự.')
], handleValidationErrors, authController.login);

router.post('/forgot-password', forgotPasswordLimiter, [
    body('email')
        .trim()
        .notEmpty().withMessage('Email không được để trống.')
        .isEmail().withMessage('Email không đúng định dạng.')
], handleValidationErrors, authController.forgotPassword);

router.post('/reset-password', authLimiter, [
    body('email')
        .trim()
        .notEmpty().withMessage('Email không được để trống.')
        .isEmail().withMessage('Email không đúng định dạng.'),
    body('resetCode')
        .trim()
        .notEmpty().withMessage('Mã xác nhận không được để trống.'),
    body('newPassword')
        .notEmpty().withMessage('Mật khẩu mới không được để trống.')
        .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/)
        .withMessage('Mật khẩu mới phải có ít nhất 8 ký tự, gồm ít nhất 1 chữ hoa, 1 chữ thường và 1 chữ số.')
], handleValidationErrors, authController.resetPassword);

router.post('/refresh-token', authController.refreshToken);
router.post('/logout', authController.logout);

router.post('/auth/2fa/setup', authController.setup2FA);
router.post('/auth/2fa/verify', [
    body('token').trim().notEmpty().withMessage('Mã OTP không được để trống.')
], handleValidationErrors, authController.verify2FA);
router.post('/auth/2fa/disable', [
    body('password').notEmpty().withMessage('Mật khẩu không được để trống.'),
    body('token').trim().notEmpty().withMessage('Mã OTP không được để trống.')
], handleValidationErrors, authController.disable2FA);
router.post('/auth/2fa/login-verify', authLimiter, [
    body('tempToken').notEmpty().withMessage('Phiên xác thực 2FA không hợp lệ.'),
    body('token').trim().notEmpty().withMessage('Mã OTP không được để trống.')
], handleValidationErrors, authController.verify2FALogin);

module.exports = router;
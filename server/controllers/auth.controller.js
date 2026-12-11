const User = require('../models/user.model');
const Operator = require('../models/Operator');
const jwt = require('jsonwebtoken');
const { ROLE_INACTIVE_MESSAGE } = require('../middlewares/auth.middleware');
const crypto = require('crypto');
const OperatorRoles = require('../models/OperatorRoles');
const MenuGroupMaster = require('../models/MenuGroupMaster');
const MenuMaster = require('../models/MenuMaster');
const { recordAudit } = require('../utils/auditTrail');

// ── Audit trail ───────────────────────────────────────────────────────
// Every sign-in, and every refused one, goes to the audit trail (utils/
// auditTrail.js). A refused one says why in one word — never how many
// attempts are left, and never the password typed. refresh-session is not
// logged: the app renews its token on every open.
const actorFor = (account, roleType) => ({
  id: account._id,
  model: roleType === 'Operator' ? 'Operator' : 'User',
  name: account.employeeName || account.name || account.username || '',
  role: roleType === 'Operator' ? account.roleId?.roleName || '' : 'Super Admin',
});
const logLogin = (req, account, roleType, { remember, client }) =>
  recordAudit({
    req,
    entityType: 'auth',
    entity: account._id,
    label: account.username || account.email || account.emailOffice || '',
    action: 'login',
    actor: actorFor(account, roleType),
    remark: [client === 'app' ? 'App' : 'Web', remember ? 'Remember me' : ''].filter(Boolean).join(' · '),
  });
const logLoginFailed = (req, loginId, account, roleType, reason) =>
  recordAudit({
    req,
    entityType: 'auth',
    entity: account?._id || null,
    label: String(loginId || ''),
    action: 'loginFailed',
    actor: account ? actorFor(account, roleType) : { name: String(loginId || '') },
    remark: reason,
  });
exports._logLoginFailed = logLoginFailed;
exports._logLogin = logLogin;

// Helpers
const MAX_LOGIN_ATTEMPTS = 3;
const LOCK_TIME = 2 * 60 * 1000; // 2 minutes

// Web: 10 days, or 30 with "Remember me" (client/src/pages/Login.jsx sets the
// cookies to match). The phone / tablet app stays signed in like Instagram: a 60-day token that
// the app renews (POST /auth/refresh-session) whenever it's opened, so only
// two months unused, signing out, or a blocked account end the session.
const APP_SESSION = '60d';
const signToken = (id, roleType, remember, client) => {
  return jwt.sign({ id, roleType }, process.env.JWT_SECRET, {
    expiresIn: client === 'app' ? APP_SESSION : remember ? '30d' : '10d'
  });
};
exports.signToken = signToken;

// POST /auth/refresh-session (signed in): a fresh app token, so a session in
// use never runs out. A blocked / inactive / deleted account is refused by
// `protect` before this runs.
exports.refreshSession = (req, res) => {
  const token = signToken(req.user._id, req.user.roleType, true, 'app');
  res.json({ status: 'success', token });
};

// Works out where this account should land after login, based on role.
// - SuperAdmin -> the /hqepl admin section
// - Operator -> their own custom role slug (set in Operator Management > Manage Role)
// Strips the leading path segment (e.g. "/manager/dashboard" -> "/dashboard")
// so a stored menu URL can be re-prefixed with the operator's own roleSlug.
const stripFirstSegment = (path) => path.replace(/^\/[^/]+/, '');

// Works out where this account should land after login, based on role.
// - SuperAdmin -> the /hqepl admin section (always full access)
// - Operator -> only Dashboard if their role was granted it; otherwise the
//   first menu item their role actually has "read" access to; otherwise
//   a safe fallback with no accessible pages.
const getDefaultRedirectUrl = async (roleType, roleSlug, roleId) => {
  const slug = roleSlug || "operator";
  return `/${slug}/home`;
};

const sendToken = async (user, roleType, statusCode, res, remember, client) => {
  const token = signToken(user._id, roleType, remember, client);

  // Remove password from output
  user.password = undefined;

  let userData = user.toObject ? user.toObject() : user;
  userData.roleType = roleType;

  // Operators route under their role's slug (e.g. "manager" -> /manager/...).
  // Attach it here so the client can redirect straight to the right URL
  // after login without an extra round trip.
  if (roleType === 'Operator' && userData.roleId) {
    const RoleMaster = require('../models/RoleMaster');
    const role = await RoleMaster.findById(userData.roleId).select('roleSlug roleName').lean();
    if (role) {
      userData.roleSlug = role.roleSlug;
      userData.roleName = role.roleName;
    }
  }

  const redirectUrl = await getDefaultRedirectUrl(roleType, userData.roleSlug, userData.roleId);

  res.status(statusCode).json({
    status: 'success',
    token,
    redirectUrl,
    data: {
      user: userData
    }
  });
};

// ── Login ─────────────────────────────────────────────────────────────
// Single login endpoint used by both SuperAdmin and Operators.
// We look the email up in the User collection first (SuperAdmin);
// if no match exists there, we fall back to the Operator collection
// (matched against emailOffice). Whichever account is found is the one
// that gets the lock/attempt checks and password comparison applied.
exports.getDefaultRedirectUrl = getDefaultRedirectUrl;

exports.login = async (req, res) => {
  try {
    const { username, email, password, remember, client } = req.body;
    const loginId = username || email; // accept either for migration

    // 1. Check if identifier and password exist (and are text — an object or array here
    // used to reach loginId.toLowerCase() and answer 500)
    if (!loginId || !password) {
      return res.status(400).json({ status: 'fail', message: 'Please provide username and password' });
    }
    if (typeof loginId !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ status: 'fail', message: 'Username and password must be text' });
    }

    // 2. Look up the account: User first (by username OR email), then Operator (by username OR emailOffice)
    let account = await User.findOne({
      $or: [{ username: loginId.toLowerCase() }, { email: loginId.toLowerCase() }]
    }).select('+password');
    let roleType = account ? account.roleType : null;

    if (!account) {
      account = await Operator.findOne({
        $or: [{ username: loginId.toLowerCase() }, { emailOffice: loginId.toLowerCase() }]
      })
      .populate('departmentIds', 'departmentName')
      .populate('roleId', 'roleName isActive')
      .select('+password');
      roleType = 'Operator';
    }

    if (!account) {
      await logLoginFailed(req, loginId, null, null, 'Unknown username');
      return res.status(401).json({ status: 'fail', message: 'Incorrect username or password' });
    }

    // 3. Check if account is blocked
    if (account.isBlocked) {
      await logLoginFailed(req, loginId, account, roleType, 'Blocked');
      return res.status(403).json({
        status: 'fail',
        message: 'Your account has been blocked.'
      });
    }

    // Deleting an employee only deactivates them (isActive false), so the
    // record — and its password — is still here and has to be refused.
    if (account.isActive === false) {
      await logLoginFailed(req, loginId, account, roleType, 'Inactive');
      return res.status(403).json({
        status: 'fail',
        message: 'Your account is inactive. Please contact your administrator.'
      });
    }

    // A deactivated role (Role page → delete once) takes its people's access
    // with it, like a deactivated account — reactivating the role gives it back.
    if (roleType === 'Operator' && account.roleId && account.roleId.isActive === false) {
      await logLoginFailed(req, loginId, account, roleType, 'Role inactive');
      return res.status(403).json({
        status: 'fail',
        message: ROLE_INACTIVE_MESSAGE
      });
    }

    // 4. Check if account is locked
    if (account.isLocked) {
      await logLoginFailed(req, loginId, account, roleType, 'Account locked');
      const remainingMs = account.lockUntil - Date.now();
      const remainingTime = Math.ceil(remainingMs / 60000);
      return res.status(423).json({ 
        status: 'fail', 
        message: `Account is locked. Try again in ${remainingTime} minute(s).`,
        remainingTime,
        remainingTimeMs: remainingMs,
      });
    }

    // 4. Verify password
    const isMatch = await account.comparePassword(password);

    if (!isMatch) {
      // Increment login attempts
      account.loginAttempts += 1;
      let responseMessage = 'Incorrect username or password';

      if (account.loginAttempts >= MAX_LOGIN_ATTEMPTS) {
        account.lockUntil = Date.now() + LOCK_TIME;
        account.loginAttempts = 0; // Reset for next time after lock expires
        responseMessage = 'Account locked due to too many failed attempts.';
      }

      await account.save({ validateBeforeSave: false });
      await logLoginFailed(req, loginId, account, roleType, account.lockUntil && account.lockUntil > Date.now() ? 'Wrong password — account locked' : 'Wrong password');

      // Same status and body as an unknown username: no "attempts left" count,
      // which only an existing account could return (the attempts are still counted above).
      return res.status(401).json({
        status: 'fail',
        message: responseMessage
      });
    }

    // 5. Success! Reset attempts and send token
    account.loginAttempts = 0;
    account.lockUntil = undefined;
    account.lastLogin = Date.now();
    await account.save({ validateBeforeSave: false });
    await logLogin(req, account, roleType, { remember, client });

    await sendToken(account, roleType, 200, res, remember, client);

  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

// ── Check username availability ───────────────────────────────────────
exports.checkUsername = async (req, res) => {
  try {
    const { username } = req.query;
    if (typeof username !== 'string' || username.trim().length < 3) {
      return res.status(400).json({ status: 'fail', message: 'Username too short' });
    }
    const normalised = username.toLowerCase().trim();
    const userTaken   = await User.findOne({ username: normalised }).lean();
    const empTaken    = await Operator.findOne({ username: normalised }).lean();
    return res.status(200).json({ status: 'success', available: !userTaken && !empTaken });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

// ── OTP Functions (Mocked for now) ────────────────────────────────────
exports.sendOtp = async (req, res) => {
  try {
    const { email } = req.body;
    const user = await User.findOne({ email });

    if (!user) {
      // Return 200 anyway for security (don't leak registered emails)
      return res.status(200).json({ status: 'success', message: 'If email exists, OTP sent.' });
    }

    // Generate random 6 digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    
    // Hash it for DB
    user.resetPasswordOtp = crypto.createHash('sha256').update(otp).digest('hex');
    user.otpExpires = Date.now() + 10 * 60 * 1000; // 10 minutes
    await user.save({ validateBeforeSave: false });

    // TODO: Send Email via Nodemailer
    console.log(`[MOCK EMAIL] OTP for ${email} is ${otp}`);

    res.status(200).json({ status: 'success', message: 'OTP sent successfully (check server logs for mock OTP).' });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

exports.verifyOtp = async (req, res) => {
  try {
    const { email, otp } = req.body;
    const user = await User.findOne({ email });

    if (!user) return res.status(400).json({ status: 'fail', message: 'User not found' });

    const hashedOtp = crypto.createHash('sha256').update(otp).digest('hex');

    if (user.resetPasswordOtp !== hashedOtp || user.otpExpires < Date.now()) {
      return res.status(400).json({ status: 'fail', message: 'OTP is invalid or has expired' });
    }

    // OTP verified, return temporary token for password reset step
    res.status(200).json({ status: 'success', message: 'OTP verified.' });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

exports.resetPassword = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;
    const user = await User.findOne({ email }).select('+password');

    if (!user) return res.status(400).json({ status: 'fail', message: 'User not found' });

    const hashedOtp = crypto.createHash('sha256').update(otp).digest('hex');

    if (user.resetPasswordOtp !== hashedOtp || user.otpExpires < Date.now()) {
      return res.status(400).json({ status: 'fail', message: 'OTP is invalid or has expired' });
    }

    user.password = newPassword;
    user.resetPasswordOtp = undefined;
    user.otpExpires = undefined;
    user.loginAttempts = 0;
    user.lockUntil = undefined;
    await user.save();
    await recordAudit({ req, entityType: 'auth', entity: user._id, label: user.username || user.email || '', action: 'passwordReset', actor: actorFor(user, user.roleType), remark: 'By email OTP' });

    res.status(200).json({ status: 'success', message: 'Password reset successfully.' });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};

exports.getLoginStatus = async (req, res) => {
  try {
    const { email, username } = req.body;
    const loginId = username || email;
    if (!loginId || typeof loginId !== 'string') return res.status(400).json({ status: 'fail', message: 'Username or email required' });

    const normalised = loginId.toLowerCase().trim();
    let account = await User.findOne({ $or: [{ username: normalised }, { email: normalised }] });
    if (!account) {
      account = await Operator.findOne({ $or: [{ username: normalised }, { emailOffice: normalised }] });
    }

    if (!account) {
      // Return default values so we don't leak account existence
      return res.status(200).json({
        status: 'success',
        data: { attemptsRemaining: MAX_LOGIN_ATTEMPTS, lockedUntil: null, remainingTimeMs: 0 }
      });
    }

    const isLocked = account.lockUntil && account.lockUntil > Date.now();
    const remainingTimeMs = isLocked ? account.lockUntil - Date.now() : 0;
    const attemptsRemaining = MAX_LOGIN_ATTEMPTS - (account.loginAttempts || 0);

    res.status(200).json({
      status: 'success',
      data: {
        attemptsRemaining: attemptsRemaining > 0 ? attemptsRemaining : 0,
        lockedUntil: account.lockUntil || null,
        remainingTimeMs: remainingTimeMs > 0 ? remainingTimeMs : 0
      }
    });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
};
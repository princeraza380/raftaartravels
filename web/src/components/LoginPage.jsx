import React, { useState, useEffect } from 'react';
import {
  User,
  Car,
  ShieldCheck,
  Lock,
  Mail,
  Phone,
  ArrowRight,
  AlertCircle,
  KeyRound,
  Check,
  Server,
} from 'lucide-react';
import {
  authApi,
  setAuthSession,
  isNativeApp,
  getApiBaseUrl,
  setApiBaseUrl,
  tripsApi,
} from '../api';
import PhoneOtpVerification from './PhoneOtpVerification';
import RaftarLogo from './RaftarLogo';
import PasswordInput from './PasswordInput';

const PORTALS = {
  customer: {
    key: 'customer',
    title: 'User portal',
    roleLabel: 'Traveler & rider',
    subtitle: 'Search intercity departures, hold seats, request local rides, and manage tickets',
    icon: User,
    allowSignup: true,
    bullets: [
      'Search verified routes and 2+1 sleeper decks',
      'Request local bike, auto, or cab rides',
      'Download QR boarding passes and PDF tickets',
    ],
  },
  driver: {
    key: 'driver',
    title: 'Driver portal',
    roleLabel: 'Fleet partner',
    subtitle: 'Receive incoming user ride requests, accept trips, and update ride stages',
    icon: Car,
    allowSignup: true,
    bullets: [
      'Receive all live user ride requests',
      'Toggle online availability by region',
      'Progress trips from pickup arrival to completion',
    ],
  },
  admin: {
    key: 'admin',
    title: 'Admin portal',
    roleLabel: 'Operations staff',
    subtitle: 'Protected console for bookings, fleet status, payments, support, and audit logs',
    icon: ShieldCheck,
    allowSignup: false,
    bullets: [
      'Token and role-protected administration routes',
      'Full visibility across bookings, rides, and payments',
      'Support queue resolution and gate QR validation',
    ],
  },
};

export default function LoginPage({ initialPortal = 'customer', onLoginSuccess, onSwitchPortalPath }) {
  const [portal, setPortal] = useState(PORTALS[initialPortal] ? initialPortal : 'customer');
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');

  const [licenseNumber, setLicenseNumber] = useState('');
  const [vehicleType, setVehicleType] = useState('cab_economy');
  const [vehicleModel, setVehicleModel] = useState('');
  const [vehicleReg, setVehicleReg] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [loginMethod, setLoginMethod] = useState('password'); // 'password' | 'otp'
  const [registerPhoneToken, setRegisterPhoneToken] = useState('');

  // Admin 2FA state
  const [twoFaChallengeId, setTwoFaChallengeId] = useState('');
  const [twoFaCode, setTwoFaCode] = useState('');
  const [twoFaMeta, setTwoFaMeta] = useState(null);

  // Forgot Password state (all portals)
  const [forgotMethod, setForgotMethod] = useState('phone'); // 'phone' | 'email'
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotChallengeId, setForgotChallengeId] = useState('');
  const [forgotMaskedEmail, setForgotMaskedEmail] = useState('');
  const [forgotCode, setForgotCode] = useState('');
  const [forgotPhone, setForgotPhone] = useState('');
  const [forgotPhoneToken, setForgotPhoneToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  const [showServerConfig, setShowServerConfig] = useState(() => isNativeApp());
  const [serverUrl, setServerUrl] = useState(() => getApiBaseUrl());
  const [serverStatus, setServerStatus] = useState(null);

  useEffect(() => {
    if (PORTALS[initialPortal]) {
      setPortal(initialPortal);
      if (!PORTALS[initialPortal].allowSignup) {
        setMode('login');
      }
    }
  }, [initialPortal]);

  const currentPortal = PORTALS[portal];
  const PortalIcon = currentPortal.icon;

  const handleSelectPortal = (nextKey) => {
    setPortal(nextKey);
    setError('');
    setSuccessMsg('');
    setTwoFaChallengeId('');
    setForgotChallengeId('');
    setForgotPhoneToken('');
    setRegisterPhoneToken('');
    if (nextKey === 'admin') {
      setLoginMethod('password');
      setForgotMethod('email');
    }
    if (!PORTALS[nextKey].allowSignup && mode === 'register') {
      setMode('login');
    } else if (mode === 'admin_2fa') {
      setMode('login');
    }
    if (onSwitchPortalPath) {
      onSwitchPortalPath(nextKey);
    }
  };

  const handlePhoneOtpLogin = async ({ idToken }) => {
    setError('');
    setSuccessMsg('');
    setLoading(true);
    try {
      const res = await authApi.phoneLogin({
        firebase_id_token: idToken,
        portal_role: portal,
      });
      setAuthSession(res.token, res.user);
      if (onLoginSuccess) {
        onLoginSuccess(res.user, res.token, res.driver_profile);
      }
    } catch (err) {
      setError(err.message || 'Mobile OTP sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setLoading(true);

    try {
      let res;
      if (mode === 'login') {
        res = await authApi.login({
          identifier: email,
          password,
          portal_role: portal,
        });
        if (res.requires_2fa) {
          setTwoFaChallengeId(res.challenge_id);
          setTwoFaMeta({
            two_factor_mode: res.two_factor_mode,
            security_question: res.security_question,
            masked_email: res.masked_email,
            masked_phone: res.masked_phone,
            message: res.message,
          });
          setTwoFaCode('');
          setMode('admin_2fa');
          return;
        }
      } else {
        if (password !== confirmPassword) {
          setError('Password and confirm password do not match.');
          setLoading(false);
          return;
        }
        res = await authApi.register({
          email,
          password,
          first_name: firstName,
          last_name: lastName,
          phone,
          role: portal,
          ...(portal === 'driver'
            ? {
              license_number: licenseNumber,
              vehicle_type: vehicleType,
              vehicle_model: vehicleModel,
              vehicle_reg: vehicleReg,
            }
            : {}),
        });
      }

      setAuthSession(res.token, res.user);
      if (onLoginSuccess) {
        onLoginSuccess(res.user, res.token, res.driver_profile);
      }
    } catch (err) {
      if (
        mode === 'register' &&
        (err.status === 400 || err.status === 401) &&
        /otp|token|mobile/i.test(err.message || '')
      ) {
        setRegisterPhoneToken('');
      }
      setError(err.message || 'Authentication failed. Check your credentials');
    } finally {
      setLoading(false);
    }
  };

  const handleVerify2fa = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setLoading(true);
    try {
      const res = await authApi.verifyAdmin2fa(twoFaChallengeId, twoFaCode);
      setAuthSession(res.token, res.user);
      if (onLoginSuccess) {
        onLoginSuccess(res.user, res.token, res.driver_profile);
      }
    } catch (err) {
      if (err.data?.alert_sent_to_phone) {
        setTwoFaCode('');
      }
      setError(err.message || 'Invalid 2FA verification code.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend2fa = async () => {
    setError('');
    setSuccessMsg('');
    setLoading(true);
    try {
      const res = await authApi.resendAdmin2fa(twoFaChallengeId);
      setSuccessMsg(res.message);
    } catch (err) {
      setError(err.message || 'Could not resend 2FA code.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendForgotOtp = async (e) => {
    if (e) e.preventDefault();
    setError('');
    setSuccessMsg('');
    setLoading(true);
    try {
      const res = await authApi.forgotPassword(forgotIdentifier || email, portal);
      setForgotChallengeId(res.challenge_id);
      setForgotMaskedEmail(res.masked_email);
      setSuccessMsg(res.message);
    } catch (err) {
      setError(err.message || 'Could not send reset verification code.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (newPassword !== confirmNewPassword) {
      setError('New password and confirm password do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await authApi.resetPassword({
        challenge_id: forgotChallengeId,
        code: forgotCode,
        new_password: newPassword,
        confirm_password: confirmNewPassword,
      });
      setSuccessMsg(res.message || 'Password reset successful! Sign in with your new password.');
      setEmail(forgotIdentifier || email);
      setPassword('');
      setForgotChallengeId('');
      setForgotCode('');
      setNewPassword('');
      setConfirmNewPassword('');
      setMode('login');
    } catch (err) {
      setError(err.message || 'Failed to reset password.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPasswordPhone = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (!forgotPhoneToken) {
      setError('Please verify your mobile number with OTP first.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('New password and confirm password do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await authApi.resetPasswordPhone({
        firebase_id_token: forgotPhoneToken,
        portal_role: portal,
        new_password: newPassword,
        confirm_password: confirmNewPassword,
      });
      setSuccessMsg(res.message || 'Password reset successful! Sign in with your new password.');
      setPassword('');
      setForgotPhoneToken('');
      setNewPassword('');
      setConfirmNewPassword('');
      setMode('login');
    } catch (err) {
      setError(err.message || 'Failed to reset password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-64px)] bg-[#F8FAFC] text-[#172B4D] flex items-center justify-center px-4 sm:px-6 py-8 sm:py-12">
      <div className="max-w-4xl w-full space-y-6 rt-enter">
        {/* Heading */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-2">
            <RaftarLogo size="lg" variant="light" />
            <h1 className="text-[24px] sm:text-[28px] font-bold tracking-tight text-[#102A43] leading-tight">
              Sign in to Raftar Travel
            </h1>
            <p className="text-[14px] text-slate-600">
              Choose your portal to continue with role-verified access
            </p>
          </div>
        </div>

        {/* 3 Separate Role Portals */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {Object.values(PORTALS).map((p) => {
            const Icon = p.icon;
            const isSelected = portal === p.key;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => handleSelectPortal(p.key)}
                className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${isSelected
                  ? 'bg-[#102A43] border-[#102A43] text-white shadow-sm'
                  : 'bg-white border-[#E2E8F0] hover:border-[#38BDF8] text-[#172B4D]'
                  }`}
              >
                <div className="flex items-center justify-between mb-3">
                  <Icon
                    className={`w-4 h-4 ${isSelected ? 'text-[#FF8A3D]' : 'text-[#102A43]'}`}
                    strokeWidth={1.75}
                  />
                  <span className={`text-[12px] font-mono ${isSelected ? 'text-[#38BDF8]' : 'text-slate-500'}`}>
                    {p.roleLabel}
                  </span>
                </div>
                <div className={`text-[15px] font-semibold ${isSelected ? 'text-white' : 'text-[#172B4D]'}`}>
                  {p.title}
                </div>
                <p className={`text-[13px] mt-1 leading-snug ${isSelected ? 'text-slate-300' : 'text-slate-500'}`}>
                  {p.subtitle}
                </p>
              </button>
            );
          })}
        </div>

        {/* Auth Card */}
        <div className="bg-white border border-[#E2E8F0] rounded-2xl shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-12">
          {/* Left Context & Photo Hero Panel */}
          <div
            className="md:col-span-5 bg-[#102A43] text-white p-6 sm:p-8 flex flex-col justify-between space-y-6 bg-cover bg-center"
            style={{
              backgroundImage:
                "linear-gradient(180deg, rgba(16,42,67,0.82) 0%, rgba(16,42,67,0.62) 45%, rgba(16,42,67,0.94) 100%), url('/images/hero-login.jpg')",
            }}
          >
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 text-[12px] text-[#38BDF8] font-semibold bg-[#102A43]/75 border border-white/15 px-3 py-1 rounded-full w-fit">
                <PortalIcon className="w-3.5 h-3.5 text-[#FF8A3D]" strokeWidth={1.75} />
                <span>{currentPortal.title}</span>
              </div>

              <div className="space-y-1.5 pt-2">
                <h2 className="text-[24px] font-bold text-white leading-tight">
                  Explore More.
                  <br />
                  Travel Better.
                </h2>
                <p className="text-[13px] text-slate-200">
                  {mode === 'login'
                    ? 'Your next journey is just a login away.'
                    : `Create your ${portal === 'driver' ? 'driver' : 'traveler'} account in seconds.`}
                </p>
              </div>

              <ul className="space-y-2 text-[13px] text-slate-100 pt-1">
                {currentPortal.bullets.map((line, idx) => (
                  <li key={idx} className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-[#38BDF8] flex-shrink-0 mt-0.5" strokeWidth={2} />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="bg-[#0D2236]/90 backdrop-blur-xs border border-white/15 rounded-xl p-4 space-y-2.5 text-[13px]">
              <div className="flex items-center gap-2 text-[13px] font-medium text-slate-300">
                <KeyRound className="w-4 h-4 text-slate-400 flex-shrink-0" strokeWidth={1.75} />
                <span>Demo account</span>
              </div>
              <div className="font-mono text-slate-200 space-y-1.5">
                {portal === 'customer' && (
                  <>
                    <div className="flex items-center gap-4">
                      <span className="text-slate-400 w-12 flex-shrink-0">Email</span>
                      <span className="text-white select-all break-all" data-no-translate="true">
                        customer@raftaar.travel
                      </span>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="text-slate-400 w-12 flex-shrink-0">Pass</span>
                      <span className="text-white select-all" data-no-translate="true">
                        Pass@1234
                      </span>
                    </div>
                  </>
                )}
                {portal === 'driver' && (
                  <>
                    <div className="flex items-center gap-4">
                      <span className="text-slate-400 w-12 flex-shrink-0">Email</span>
                      <span className="text-white select-all break-all" data-no-translate="true">
                        driver@raftaar.travel
                      </span>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="text-slate-400 w-12 flex-shrink-0">Pass</span>
                      <span className="text-white select-all" data-no-translate="true">
                        Pass@1234
                      </span>
                    </div>
                  </>
                )}
                {portal === 'admin' && (
                  <>
                    <div className="flex items-center gap-4">
                      <span className="text-slate-400 w-12 flex-shrink-0">Email</span>
                      <span className="text-white select-all break-all" data-no-translate="true">
                        ops.demo@raftaar.travel
                      </span>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="text-slate-400 w-12 flex-shrink-0">Pass</span>
                      <span className="text-white select-all" data-no-translate="true">
                        DemoAdmin@2026
                      </span>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="text-slate-400 w-12 flex-shrink-0">2FA</span>
                      <span className="text-white select-all" data-no-translate="true">
                        delhi
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Right Form */}
          <div className="md:col-span-7 p-6 sm:p-8 space-y-5">
            {mode !== 'admin_2fa' && mode !== 'forgot' && (
              currentPortal.allowSignup ? (
                <div className="flex bg-[#F8FAFC] p-1 rounded-xl border border-[#E2E8F0] text-[13px] font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError('');
                      setSuccessMsg('');
                    }}
                    className={`flex-1 h-9 rounded-lg transition-colors cursor-pointer ${mode === 'login'
                      ? 'bg-[#102A43] text-white shadow-xs'
                      : 'text-slate-600 hover:text-[#102A43]'
                      }`}
                  >
                    Sign in
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError('');
                      setSuccessMsg('');
                    }}
                    className={`flex-1 h-9 rounded-lg transition-colors cursor-pointer ${mode === 'register'
                      ? 'bg-[#102A43] text-white shadow-xs'
                      : 'text-slate-600 hover:text-[#102A43]'
                      }`}
                  >
                    Create account
                  </button>
                </div>
              ) : (
                <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-4 py-3 text-[13px] text-[#172B4D] flex items-center gap-2.5">
                  <Lock className="w-4 h-4 text-[#FF8A3D] flex-shrink-0" strokeWidth={1.75} />
                  <span>Staff credentials + Two-Factor Authentication required for Admin</span>
                </div>
              )
            )}

            {error && (
              <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl flex items-start gap-2.5 text-[13px]">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-red-600" strokeWidth={1.75} />
                <span>{error}</span>
              </div>
            )}

            {successMsg && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-xl flex items-start gap-2.5 text-[13px]">
                <Check className="w-4 h-4 flex-shrink-0 mt-0.5 text-emerald-600" strokeWidth={2} />
                <span>{successMsg}</span>
              </div>
            )}

            {/* ADMIN TWO-FACTOR AUTHENTICATION STEP */}
            {mode === 'admin_2fa' ? (
              <form onSubmit={handleVerify2fa} className="space-y-4">
                <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 space-y-1.5">
                  <div className="text-[14px] font-semibold text-[#172B4D] flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#102A43]" strokeWidth={1.75} />
                    <span>Admin Two-Factor Authentication</span>
                  </div>
                  {twoFaMeta?.security_question ? (
                    <div className="pt-1 space-y-1">
                      <div className="text-[12px] text-slate-500">Security Question:</div>
                      <div className="text-[15px] font-semibold text-[#102A43]">
                        {twoFaMeta.security_question}
                      </div>
                    </div>
                  ) : (
                    <p className="text-[12px] text-slate-600 leading-relaxed">
                      {twoFaMeta?.message ||
                        `Enter the 6-digit verification code sent to your registered phone (${twoFaMeta?.masked_phone}) and email (${twoFaMeta?.masked_email}).`}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-[#172B4D] mb-1.5">
                    {twoFaMeta?.security_question
                      ? 'Your security answer (or 6-digit recovery code sent to phone)'
                      : '6-digit 2FA verification code'}
                  </label>
                  <input
                    type="text"
                    required
                    value={twoFaCode}
                    onChange={(e) => setTwoFaCode(e.target.value)}
                    placeholder={
                      twoFaMeta?.security_question
                        ? 'Enter answer or phone verification code'
                        : 'Enter 6-digit code'
                    }
                    maxLength={60}
                    className="w-full h-11 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 text-[15px] text-[#172B4D] placeholder-slate-400 focus:outline-none focus:bg-white focus:border-[#102A43] focus:ring-2 focus:ring-[#38BDF8]/25"
                  />
                  <p className="text-[11px] text-slate-500 mt-1.5">
                    If you enter an incorrect answer or code, a security alert &amp; 6-digit verification code is sent immediately to your registered phone number and email.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-11 px-4 rounded-xl bg-[#102A43] hover:bg-[#163656] text-white text-[14px] font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-colors"
                >
                  <span>{loading ? 'Verifying 2FA...' : 'Verify & enter Admin console'}</span>
                  <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
                </button>

                <div className="flex items-center justify-between text-[12px] pt-1">
                  <button
                    type="button"
                    onClick={handleResend2fa}
                    disabled={loading}
                    className="text-[#102A43] font-medium hover:underline cursor-pointer"
                  >
                    Resend code to phone &amp; mail
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError('');
                      setSuccessMsg('');
                    }}
                    className="text-slate-500 hover:text-[#172B4D] cursor-pointer"
                  >
                    Back to sign in
                  </button>
                </div>
              </form>
            ) : mode === 'forgot' ? (
              /* FORGOT PASSWORD & CREATE NEW PASSWORD (ALL ROLES) */
              <div className="space-y-4">
                <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 space-y-1">
                  <div className="text-[14px] font-semibold text-[#172B4D] flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#FF8A3D]" strokeWidth={1.75} />
                    <span>Reset password ({currentPortal.title})</span>
                  </div>
                  <p className="text-[12px] text-slate-600">
                    {forgotMethod === 'phone' && portal !== 'admin'
                      ? 'Verify your registered mobile number with Firebase OTP, then set a new password.'
                      : !forgotChallengeId
                        ? 'Enter your registered email ID or username. We will send a 6-digit verification code to your registered email.'
                        : `Enter the verification code sent to ${forgotMaskedEmail} and create your new password.`}
                  </p>
                </div>

                {portal !== 'admin' && (
                  <div className="flex items-center gap-2 text-[12px]">
                    <button
                      type="button"
                      onClick={() => {
                        setForgotMethod('phone');
                        setError('');
                        setSuccessMsg('');
                      }}
                      className={`px-3 py-1.5 rounded-lg border font-medium cursor-pointer transition-colors ${forgotMethod === 'phone'
                        ? 'bg-[#102A43] border-[#102A43] text-white'
                        : 'bg-[#F8FAFC] border-[#E2E8F0] text-slate-600 hover:text-[#102A43]'
                        }`}
                    >
                      Mobile OTP
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setForgotMethod('email');
                        setError('');
                        setSuccessMsg('');
                      }}
                      className={`px-3 py-1.5 rounded-lg border font-medium cursor-pointer transition-colors ${forgotMethod === 'email'
                        ? 'bg-[#102A43] border-[#102A43] text-white'
                        : 'bg-[#F8FAFC] border-[#E2E8F0] text-slate-600 hover:text-[#102A43]'
                        }`}
                    >
                      Email OTP
                    </button>
                  </div>
                )}

                {forgotMethod === 'phone' && portal !== 'admin' ? (
                  <form onSubmit={handleResetPasswordPhone} className="space-y-3.5">
                    <PhoneOtpVerification
                      phone={forgotPhone}
                      onPhoneChange={setForgotPhone}
                      verifiedToken={forgotPhoneToken}
                      onVerified={({ idToken }) => setForgotPhoneToken(idToken)}
                      onResetVerification={() => setForgotPhoneToken('')}
                      title="Verify Registered Mobile"
                      subtitle="Confirm your mobile number via Firebase SMS OTP."
                      compact
                    />
                    {forgotPhoneToken && (
                      <>
                        <div>
                          <label className="block text-[13px] font-medium text-[#172B4D] mb-1.5">
                            Create new password
                          </label>
                          <PasswordInput
                            required
                            minLength={6}
                            autoComplete="new-password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="At least 6 characters"
                            ariaLabel="Create new password"
                          />
                        </div>
                        <div>
                          <label className="block text-[13px] font-medium text-[#172B4D] mb-1.5">
                            Confirm new password
                          </label>
                          <PasswordInput
                            required
                            minLength={6}
                            autoComplete="new-password"
                            value={confirmNewPassword}
                            onChange={(e) => setConfirmNewPassword(e.target.value)}
                            placeholder="Re-enter new password"
                            ariaLabel="Confirm new password"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={loading}
                          className="w-full h-11 px-4 rounded-xl bg-[#FF8A3D] hover:bg-[#f97316] text-white text-[14px] font-semibold cursor-pointer disabled:opacity-50 transition-colors"
                        >
                          {loading ? 'Updating password...' : 'Update password'}
                        </button>
                      </>
                    )}
                  </form>
                ) : !forgotChallengeId ? (
                  <form onSubmit={handleSendForgotOtp} className="space-y-4">
                    <div>
                      <label className="block text-[13px] font-medium text-[#172B4D] mb-1.5">
                        Registered email ID or username
                      </label>
                      <input
                        type="text"
                        required
                        value={forgotIdentifier}
                        onChange={(e) => setForgotIdentifier(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full h-11 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 text-[14px] text-[#172B4D] placeholder-slate-400 focus:outline-none focus:bg-white focus:border-[#102A43] focus:ring-2 focus:ring-[#38BDF8]/25"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full h-11 px-4 rounded-xl bg-[#102A43] hover:bg-[#163656] text-white text-[14px] font-semibold cursor-pointer disabled:opacity-50 transition-colors"
                    >
                      {loading ? 'Sending code...' : 'Send code to registered email'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleResetPassword} className="space-y-3.5">
                    <div>
                      <label className="block text-[13px] font-medium text-[#172B4D] mb-1.5">
                        Email verification code
                      </label>
                      <input
                        type="text"
                        required
                        value={forgotCode}
                        onChange={(e) => setForgotCode(e.target.value)}
                        placeholder="6-digit code from email"
                        className="w-full h-11 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 text-[14px] font-mono tracking-widest text-[#172B4D] placeholder-slate-400 focus:outline-none focus:bg-white focus:border-[#102A43] focus:ring-2 focus:ring-[#38BDF8]/25"
                      />
                    </div>
                    <div>
                      <label className="block text-[13px] font-medium text-[#172B4D] mb-1.5">
                        Create new password
                      </label>
                      <PasswordInput
                        required
                        minLength={6}
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="At least 6 characters"
                        ariaLabel="Create new password"
                      />
                    </div>
                    <div>
                      <label className="block text-[13px] font-medium text-[#172B4D] mb-1.5">
                        Confirm new password
                      </label>
                      <PasswordInput
                        required
                        minLength={6}
                        autoComplete="new-password"
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        placeholder="Re-enter new password"
                        ariaLabel="Confirm new password"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full h-11 px-4 rounded-xl bg-[#FF8A3D] hover:bg-[#f97316] text-white text-[14px] font-semibold cursor-pointer disabled:opacity-50 transition-colors"
                    >
                      {loading ? 'Updating password...' : 'Verify code & create new password'}
                    </button>
                  </form>
                )}

                <div className="flex items-center justify-between text-[12px]">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError('');
                      setSuccessMsg('');
                      setForgotChallengeId('');
                      setForgotPhoneToken('');
                    }}
                    className="text-slate-500 hover:text-[#102A43] font-medium cursor-pointer"
                  >
                    Back to sign in
                  </button>
                  {forgotMethod === 'email' && forgotChallengeId && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => handleSendForgotOtp()}
                      className="text-[#102A43] font-semibold hover:underline cursor-pointer disabled:opacity-50"
                    >
                      Resend email code
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {mode === 'login' && portal !== 'admin' && (
                  <div className="flex items-center gap-2 text-[12px]">
                    <button
                      type="button"
                      onClick={() => {
                        setLoginMethod('password');
                        setError('');
                        setSuccessMsg('');
                      }}
                      className={`px-3 py-1.5 rounded-lg border font-medium transition-colors cursor-pointer ${loginMethod === 'password'
                        ? 'bg-[#102A43] border-[#102A43] text-white'
                        : 'bg-[#F8FAFC] border-[#E2E8F0] text-slate-600 hover:text-[#102A43]'
                        }`}
                    >
                      Password
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLoginMethod('otp');
                        setError('');
                        setSuccessMsg('');
                      }}
                      className={`px-3 py-1.5 rounded-lg border font-medium transition-colors cursor-pointer ${loginMethod === 'otp'
                        ? 'bg-[#102A43] border-[#102A43] text-white'
                        : 'bg-[#F8FAFC] border-[#E2E8F0] text-slate-600 hover:text-[#102A43]'
                        }`}
                    >
                      Mobile OTP
                    </button>
                  </div>
                )}

                {mode === 'login' && loginMethod === 'otp' && portal !== 'admin' ? (
                  <PhoneOtpVerification
                    phone={phone}
                    onPhoneChange={setPhone}
                    title="Sign in with Mobile OTP"
                    subtitle="Enter your registered mobile number to receive a 6-digit Firebase OTP."
                    verifyButtonLabel="Verify & Sign In"
                    onVerified={handlePhoneOtpLogin}
                  />
                ) : (
                  <form onSubmit={handleSubmit} className="space-y-4">
                    {mode === 'register' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[13px] font-medium text-[#172B4D] mb-1.5">First name</label>
                          <input
                            type="text"
                            required
                            value={firstName}
                            onChange={(e) => setFirstName(e.target.value)}
                            placeholder="Aarav"
                            className="w-full h-11 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 text-[14px] text-[#172B4D] placeholder-slate-400 focus:outline-none focus:bg-white focus:border-[#102A43] focus:ring-2 focus:ring-[#38BDF8]/25"
                          />
                        </div>
                        <div>
                          <label className="block text-[13px] font-medium text-[#172B4D] mb-1.5">Last name</label>
                          <input
                            type="text"
                            value={lastName}
                            onChange={(e) => setLastName(e.target.value)}
                            placeholder="Sharma"
                            className="w-full h-11 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 text-[14px] text-[#172B4D] placeholder-slate-400 focus:outline-none focus:bg-white focus:border-[#102A43] focus:ring-2 focus:ring-[#38BDF8]/25"
                          />
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="block text-[13px] font-medium text-[#172B4D] mb-1.5 flex items-center gap-2">
                        <Mail className="w-4 h-4 text-slate-400" strokeWidth={1.75} />
                        <span>{mode === 'login' ? 'Email or username' : 'Email address'}</span>
                      </label>
                      <input
                        type={mode === 'login' ? 'text' : 'email'}
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={mode === 'login' ? 'you@example.com' : 'name@example.com'}
                        className="w-full h-11 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 text-[14px] text-[#172B4D] placeholder-slate-400 focus:outline-none focus:bg-white focus:border-[#102A43] focus:ring-2 focus:ring-[#38BDF8]/25"
                      />
                    </div>

                    {mode === 'register' && (
                      <div>
                        <label className="block text-[13px] font-medium text-[#172B4D] mb-1.5 flex items-center gap-2">
                          <Phone className="w-4 h-4 text-slate-400" strokeWidth={1.75} />
                          <span>Mobile number</span>
                        </label>
                        <input
                          type="tel"
                          required
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="e.g. +91 98765 43210"
                          className="w-full h-11 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 text-[14px] text-[#172B4D] placeholder-slate-400 focus:outline-none focus:bg-white focus:border-[#102A43] focus:ring-2 focus:ring-[#38BDF8]/25"
                        />
                      </div>
                    )}

                    {mode === 'register' && portal === 'driver' && (
                      <div className="bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0] space-y-3">
                        <div className="text-[13px] font-semibold text-[#172B4D]">Vehicle &amp; license details</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[12px] font-medium text-slate-600 mb-1">License number</label>
                            <input
                              type="text"
                              required
                              value={licenseNumber}
                              onChange={(e) => setLicenseNumber(e.target.value)}
                              placeholder="DL-14-2026-009823"
                              className="w-full h-10 bg-white border border-[#E2E8F0] rounded-lg px-3 text-[13px] text-[#172B4D] placeholder-slate-400 focus:outline-none focus:border-[#102A43]"
                            />
                          </div>
                          <div>
                            <label className="block text-[12px] font-medium text-slate-600 mb-1">Vehicle category</label>
                            <select
                              value={vehicleType}
                              onChange={(e) => setVehicleType(e.target.value)}
                              className="w-full h-10 bg-white border border-[#E2E8F0] rounded-lg px-3 text-[13px] text-[#172B4D] focus:outline-none focus:border-[#102A43]"
                            >
                              <option value="bike">Bike</option>
                              <option value="auto">Auto rickshaw</option>
                              <option value="cab_economy">Cab economy</option>
                              <option value="cab_premium">Cab premium</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[12px] font-medium text-slate-600 mb-1">Vehicle model</label>
                            <input
                              type="text"
                              required
                              value={vehicleModel}
                              onChange={(e) => setVehicleModel(e.target.value)}
                              placeholder="Maruti Suzuki Dzire"
                              className="w-full h-10 bg-white border border-[#E2E8F0] rounded-lg px-3 text-[13px] text-[#172B4D] placeholder-slate-400 focus:outline-none focus:border-[#102A43]"
                            />
                          </div>
                          <div>
                            <label className="block text-[12px] font-medium text-slate-600 mb-1">Registration plate</label>
                            <input
                              type="text"
                              required
                              value={vehicleReg}
                              onChange={(e) => setVehicleReg(e.target.value)}
                              placeholder="DL-01-CZ-4921"
                              className="w-full h-10 bg-white border border-[#E2E8F0] rounded-lg px-3 text-[13px] text-[#172B4D] placeholder-slate-400 focus:outline-none focus:border-[#102A43]"
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-[13px] font-medium text-[#172B4D] flex items-center gap-2">
                          <Lock className="w-4 h-4 text-slate-400" strokeWidth={1.75} />
                          <span>Password</span>
                        </label>
                        {mode === 'login' && (
                          <button
                            type="button"
                            onClick={() => {
                              setMode('forgot');
                              setForgotMethod(portal === 'admin' ? 'email' : 'phone');
                              setForgotIdentifier(email || '');
                              setForgotChallengeId('');
                              setForgotPhoneToken('');
                              setError('');
                              setSuccessMsg('');
                            }}
                            className="text-[12px] font-semibold text-[#102A43] hover:text-[#FF8A3D] cursor-pointer transition-colors"
                          >
                            Forgot password?
                          </button>
                        )}
                      </div>
                      <PasswordInput
                        required
                        minLength={mode === 'register' ? 6 : undefined}
                        autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={mode === 'register' ? 'At least 6 characters' : 'Enter your password'}
                        ariaLabel="Password"
                      />
                    </div>

                    {mode === 'register' && (
                      <div>
                        <label className="text-[13px] font-medium text-[#172B4D] mb-1.5 flex items-center gap-2">
                          <Lock className="w-4 h-4 text-slate-400" strokeWidth={1.75} />
                          <span>Confirm password</span>
                        </label>
                        <PasswordInput
                          required
                          minLength={6}
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter password"
                          ariaLabel="Confirm password"
                        />
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full h-11 px-4 rounded-xl bg-[#102A43] hover:bg-[#163656] text-white text-[14px] font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer active:scale-[0.98] disabled:opacity-50"
                    >
                      <span>
                        {loading
                          ? 'Signing in...'
                          : mode === 'login'
                            ? `Sign in to ${currentPortal.title.toLowerCase()}`
                            : 'Create account'}
                      </span>
                      <ArrowRight className="w-4 h-4 text-[#FF8A3D]" strokeWidth={2} />
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* Connection Config (native mobile app only; hidden on web) */}
            {isNativeApp() && (
              <div className="pt-3 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setShowServerConfig((v) => !v)}
                  className="flex items-center justify-between w-full text-[12px] text-slate-500 hover:text-[#102A43] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <Server className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>Server settings</span>
                  </span>
                  <span className="font-mono text-[11px] text-slate-600">
                    {getApiBaseUrl() || 'Default'}
                  </span>
                </button>

                {showServerConfig && (
                  <div className="mt-3 p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl space-y-2.5">
                    <div className="text-[11px] text-slate-600">
                      Android emulator: <span className="font-mono text-[#172B4D]">http://10.0.2.2:8000</span> · Real phone: <span className="font-mono text-[#172B4D]">http://YOUR-PC-IP:8000</span>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="url"
                        value={serverUrl}
                        onChange={(e) => {
                          setServerUrl(e.target.value);
                          setServerStatus(null);
                        }}
                        placeholder="http://10.0.2.2:8000"
                        className="flex-1 h-9 bg-white border border-[#E2E8F0] rounded-lg px-2.5 text-[12px] font-mono text-[#172B4D] placeholder-slate-400 focus:outline-none focus:border-[#102A43]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          setApiBaseUrl(serverUrl);
                          setServerStatus({ type: 'loading', text: 'Testing...' });
                          try {
                            await tripsApi.getLocations();
                            setServerStatus({ type: 'ok', text: 'Connected' });
                          } catch (err) {
                            setServerStatus({ type: 'err', text: err.message || 'Unreachable' });
                          }
                        }}
                        className="h-9 px-3 rounded-lg bg-[#102A43] hover:bg-[#163656] text-[12px] font-semibold text-white cursor-pointer"
                      >
                        Save &amp; test
                      </button>
                    </div>
                    {serverStatus && (
                      <div
                        className={`text-[11px] font-mono ${serverStatus.type === 'ok'
                          ? 'text-emerald-600'
                          : serverStatus.type === 'err'
                            ? 'text-red-600'
                            : 'text-slate-600'
                          }`}
                      >
                        {serverStatus.text}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

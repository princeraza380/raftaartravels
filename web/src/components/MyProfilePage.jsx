import React, { useState, useEffect, useCallback } from 'react';
import {
  UserCircle2,
  User as UserIcon,
  Mail,
  Phone,
  ShieldCheck,
  MapPin,
  Plus,
  Trash2,
  CreditCard,
  Bell,
  KeyRound,
  Settings,
  Languages,
  CheckCircle2,
  AlertCircle,
  Camera,
  Calendar,
  Hash,
  Loader2,
  Ticket,
  LogOut,
} from 'lucide-react';
import { authApi, setAuthSession } from '../api';
import { getFirebaseCurrentUser } from '../firebase';
import PasswordInput from './PasswordInput';
import { useI18n } from '../i18n/I18nContext';
import { SUPPORTED_LANGUAGES } from '../i18n/languages';

export default function MyProfilePage({
  currentUser,
  initialSection = 'overview',
  navigate,
  onUserUpdate,
  onLogout,
}) {
  const { lang, setLang, currentLanguage, setSelectorOpen, t } = useI18n();
  const [section, setSection] = useState(initialSection);
  const [profile, setProfile] = useState(currentUser);
  const [firebaseUser, setFirebaseUser] = useState(() => getFirebaseCurrentUser());
  const [loadingProfile, setLoadingProfile] = useState(true);

  // Editable personal fields
  const [firstName, setFirstName] = useState(currentUser?.first_name || '');
  const [lastName, setLastName] = useState(currentUser?.last_name || '');
  const [phone, setPhone] = useState(currentUser?.phone || '');
  const [photoUrl, setPhotoUrl] = useState(currentUser?.profile_photo_url || '');
  const [savedAddresses, setSavedAddresses] = useState(currentUser?.saved_addresses || []);
  const [newAddress, setNewAddress] = useState({ label: 'Home', address: '', city: '', pincode: '' });
  const [savingProfile, setSavingProfile] = useState(false);

  // Payment history & notifications
  const [payments, setPayments] = useState({ wallet_transactions: [], gateway_payments: [] });
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [loadingNotifs, setLoadingNotifs] = useState(false);

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPw, setChangingPw] = useState(false);

  const [feedback, setFeedback] = useState({ type: '', text: '' });

  useEffect(() => {
    setSection(initialSection || 'overview');
  }, [initialSection]);

  const loadProfile = useCallback(async () => {
    setLoadingProfile(true);
    try {
      const res = await authApi.getProfile();
      if (res?.user) {
        setProfile(res.user);
        setFirstName(res.user.first_name || '');
        setLastName(res.user.last_name || '');
        setPhone(res.user.phone || '');
        setPhotoUrl(res.user.profile_photo_url || '');
        setSavedAddresses(Array.isArray(res.user.saved_addresses) ? res.user.saved_addresses : []);
        onUserUpdate?.(res.user);
      }
      setFirebaseUser(getFirebaseCurrentUser());
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Unable to load profile details.' });
    } finally {
      setLoadingProfile(false);
    }
  }, [onUserUpdate]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    if (section === 'payments') {
      setLoadingPayments(true);
      authApi
        .getPaymentHistory()
        .then((res) => setPayments(res || { wallet_transactions: [], gateway_payments: [] }))
        .catch(() => {})
        .finally(() => setLoadingPayments(false));
    } else if (section === 'notifications') {
      setLoadingNotifs(true);
      authApi
        .getNotifications()
        .then((res) => setNotifications(res?.notifications || []))
        .catch(() => {})
        .finally(() => setLoadingNotifs(false));
    }
  }, [section]);

  const handlePhotoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 220 * 1024) {
      setFeedback({ type: 'error', text: 'Please select an image smaller than 220 KB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPhotoUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAddAddress = () => {
    if (!newAddress.address.trim()) return;
    const next = [...savedAddresses, { ...newAddress, address: newAddress.address.trim() }];
    setSavedAddresses(next);
    setNewAddress({ label: 'Home', address: '', city: '', pincode: '' });
  };

  const handleSaveProfile = async (e) => {
    if (e) e.preventDefault();
    setFeedback({ type: '', text: '' });
    setSavingProfile(true);
    try {
      const res = await authApi.updateProfile({
        first_name: firstName,
        last_name: lastName,
        phone,
        profile_photo_url: photoUrl,
        saved_addresses: savedAddresses,
        preferred_language: lang,
      });
      if (res?.user) {
        setProfile(res.user);
        onUserUpdate?.(res.user);
      }
      setFeedback({ type: 'success', text: res?.message || 'Profile updated successfully.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Could not update profile.' });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    if (newPassword !== confirmPassword) {
      setFeedback({ type: 'error', text: 'New password and confirm password do not match.' });
      return;
    }
    setChangingPw(true);
    try {
      const res = await authApi.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
        confirm_password: confirmPassword,
      });
      if (res?.token && res?.user) {
        setAuthSession(res.token, res.user);
        onUserUpdate?.(res.user);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setFeedback({ type: 'success', text: res?.message || 'Password changed successfully.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Failed to change password.' });
    } finally {
      setChangingPw(false);
    }
  };

  const u = profile || currentUser || {};
  const fullName = `${u.first_name || ''} ${u.last_name || ''}`.trim() || firebaseUser?.displayName || u.username || '';
  const effectivePhoto = photoUrl || u.profile_photo_url || firebaseUser?.photoURL || '';
  const createdDate = u.created_at
    ? new Date(u.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    : '—';

  const sidebarItems = [
    { id: 'overview', label: t('My Profile'), icon: UserCircle2 },
    { id: 'personal', label: t('Personal Information'), icon: UserIcon },
    { id: 'payments', label: t('Payment History'), icon: CreditCard },
    { id: 'notifications', label: t('Notifications'), icon: Bell },
    { id: 'password', label: t('Change Password'), icon: KeyRound },
    { id: 'settings', label: t('Account Settings'), icon: Settings },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 rt-enter">
      {/* Page Title */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#E2E8F0]">
        <div>
          <h1 className="text-[24px] sm:text-[28px] font-bold tracking-tight text-[#102A43]">
            {t('My Profile')}
          </h1>
          <p className="text-[13px] sm:text-[14px] text-slate-600">
            Manage your verified account details, saved addresses, payments, and language preferences
          </p>
        </div>
        {u.role === 'customer' && (
          <button
            type="button"
            onClick={() => navigate('/bookings')}
            className="h-9 px-4 rounded-xl bg-[#102A43] hover:bg-[#163656] text-white text-[13px] font-semibold flex items-center gap-2 cursor-pointer transition-colors"
          >
            <Ticket className="w-4 h-4 text-[#FF8A3D]" strokeWidth={1.75} />
            <span>{t('My Bookings')}</span>
          </button>
        )}
      </div>

      {feedback.text && (
        <div
          className={`px-4 py-3 rounded-xl border text-[13px] flex items-center justify-between gap-3 ${
            feedback.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-700'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </span>
          <button type="button" onClick={() => setFeedback({ type: '', text: '' })} className="text-xs underline cursor-pointer">
            {t('Close')}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Sidebar */}
        <aside className="lg:col-span-3 space-y-2">
          <div className="bg-white border border-[#E2E8F0] rounded-2xl p-3 space-y-1 shadow-xs">
            {sidebarItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSection(item.id);
                    setFeedback({ type: '', text: '' });
                  }}
                  className={`w-full px-3.5 h-10 rounded-xl flex items-center gap-2.5 text-[13px] font-medium transition-colors cursor-pointer text-left ${
                    active
                      ? 'bg-[#102A43] text-white'
                      : 'text-[#172B4D] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#38BDF8]' : 'text-slate-500'}`} strokeWidth={1.75} />
                  <span>{item.label}</span>
                </button>
              );
            })}

            <div className="pt-2 mt-2 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={onLogout}
                className="w-full px-3.5 h-10 rounded-xl flex items-center gap-2.5 text-[13px] font-semibold text-red-600 hover:bg-red-50 transition-colors cursor-pointer text-left"
              >
                <LogOut className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                <span>{t('Logout')}</span>
              </button>
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <div className="lg:col-span-9 space-y-6">
          {loadingProfile && !profile ? (
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-8 flex items-center justify-center gap-3 text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin text-[#102A43]" />
              <span className="text-[14px]">{t('Loading...')}</span>
            </div>
          ) : section === 'overview' ? (
            <div className="space-y-6">
              {/* Profile Summary Card */}
              <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 shadow-xs space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#E2E8F0]">
                  <div className="flex items-center gap-4">
                    {effectivePhoto ? (
                      <img
                        src={effectivePhoto}
                        alt={fullName}
                        className="w-16 h-16 rounded-2xl object-cover border border-[#E2E8F0]"
                      />
                    ) : (
                      <div
                        data-no-translate
                        className="w-16 h-16 rounded-2xl bg-[#102A43] text-white text-[20px] font-bold flex items-center justify-center"
                      >
                        {(fullName || 'U').slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div>
                      <h2 data-no-translate className="text-[20px] font-bold text-[#102A43]">
                        {fullName}
                      </h2>
                      <div data-no-translate className="text-[13px] text-slate-500">
                        {u.email || firebaseUser?.email}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 mt-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {u.is_verified ? t('Verified') : t('Not Verified')}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                            u.phone_verified || firebaseUser?.phoneNumber
                              ? 'bg-sky-50 text-[#102A43] border-sky-200'
                              : 'bg-slate-50 text-slate-600 border-slate-200'
                          }`}
                        >
                          <Phone className="w-3 h-3" />
                          {u.phone_verified || firebaseUser?.phoneNumber ? `OTP ${t('Verified')}` : `Phone ${t('Not Verified')}`}
                        </span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('personal')}
                    className="h-9 px-4 rounded-xl bg-[#FF8A3D] hover:bg-[#f97316] text-white text-[13px] font-semibold cursor-pointer transition-colors"
                  >
                    Edit Profile
                  </button>
                </div>

                {/* Account Metadata Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13px]">
                  <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3.5">
                    <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                      <UserIcon className="w-3.5 h-3.5" />
                      <span>{t('Full Name')}</span>
                    </div>
                    <div data-no-translate className="font-semibold text-[#172B4D] mt-1">
                      {fullName}
                    </div>
                  </div>

                  <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3.5">
                    <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5" />
                      <span>{t('Email Address')}</span>
                    </div>
                    <div data-no-translate className="font-semibold text-[#172B4D] mt-1 break-all">
                      {u.email || '—'}
                    </div>
                  </div>

                  <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3.5">
                    <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5" />
                      <span>{t('Mobile Number')}</span>
                    </div>
                    <div data-no-translate className="font-mono font-semibold text-[#172B4D] mt-1">
                      {u.phone || firebaseUser?.phoneNumber || 'Not added'}
                    </div>
                  </div>

                  <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3.5">
                    <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                      <Hash className="w-3.5 h-3.5" />
                      <span>{t('User ID')}</span>
                    </div>
                    <div data-no-translate className="font-mono font-semibold text-[#172B4D] mt-1">
                      #{u.id} · {u.username}
                      {u.firebase_uid ? ` (FB: ${u.firebase_uid.slice(0, 10)}...)` : ''}
                    </div>
                  </div>

                  <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3.5">
                    <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5" />
                      <span>{t('Account Creation Date')}</span>
                    </div>
                    <div data-no-translate className="font-semibold text-[#172B4D] mt-1">
                      {createdDate}
                    </div>
                  </div>

                  <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3.5">
                    <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>{t('Account Verification Status')}</span>
                    </div>
                    <div className="font-semibold text-[#172B4D] mt-1">
                      {u.is_verified ? t('Verified') : t('Not Verified')}
                      {u.irctc_verified ? ` · IRCTC (${u.irctc_user_id})` : ''}
                    </div>
                  </div>
                </div>

                {/* Saved Addresses */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[14px] font-semibold text-[#102A43] flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-[#FF8A3D]" />
                      <span>{t('Saved Addresses')}</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => setSection('personal')}
                      className="text-[12px] font-semibold text-[#102A43] hover:underline cursor-pointer"
                    >
                      Manage
                    </button>
                  </div>
                  {savedAddresses.length === 0 ? (
                    <div className="text-[13px] text-slate-500 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4">
                      No saved addresses yet. Add your Home or Work address under Personal Information.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {savedAddresses.map((addr, i) => (
                        <div key={i} className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3.5 text-[13px]">
                          <div data-no-translate className="font-semibold text-[#102A43]">{addr.label}</div>
                          <div data-no-translate className="text-slate-600 mt-0.5">
                            {addr.address}
                            {addr.city ? `, ${addr.city}` : ''}
                            {addr.pincode ? ` - ${addr.pincode}` : ''}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : section === 'personal' ? (
            <form onSubmit={handleSaveProfile} className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-5 shadow-xs">
              <h2 className="text-[18px] font-bold text-[#102A43]">{t('Personal Information')}</h2>

              {/* Profile Photo Upload / URL */}
              <div className="flex flex-wrap items-center gap-4 p-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl">
                {effectivePhoto ? (
                  <img
                    src={effectivePhoto}
                    alt={fullName}
                    className="w-16 h-16 rounded-2xl object-cover border border-[#E2E8F0]"
                  />
                ) : (
                  <div
                    data-no-translate
                    className="w-16 h-16 rounded-2xl bg-[#102A43] text-white text-[18px] font-bold flex items-center justify-center"
                  >
                    {(fullName || 'U').slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="flex-1 min-w-[220px] space-y-2">
                  <div className="text-[13px] font-semibold text-[#172B4D]">{t('Profile Photo')}</div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="h-9 px-3.5 rounded-xl bg-[#102A43] hover:bg-[#163656] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                      <Camera className="w-3.5 h-3.5" />
                      <span>Upload Photo</span>
                      <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handlePhotoUpload} />
                    </label>
                    {photoUrl && (
                      <button
                        type="button"
                        onClick={() => setPhotoUrl('')}
                        className="h-9 px-3 rounded-xl bg-white border border-[#E2E8F0] text-[12px] text-red-600 cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[13px] font-medium text-[#172B4D] mb-1.5">{t('First name')}</label>
                  <input
                    type="text"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    className="w-full h-11 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 text-[14px] text-[#172B4D] focus:outline-none focus:bg-white focus:border-[#102A43]"
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-[#172B4D] mb-1.5">{t('Last name')}</label>
                  <input
                    type="text"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    className="w-full h-11 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 text-[14px] text-[#172B4D] focus:outline-none focus:bg-white focus:border-[#102A43]"
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-[#172B4D] mb-1.5">{t('Email Address')}</label>
                  <input
                    type="email"
                    disabled
                    value={u.email || ''}
                    className="w-full h-11 bg-slate-100 border border-[#E2E8F0] rounded-xl px-3.5 text-[14px] text-slate-500 cursor-not-allowed"
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-[#172B4D] mb-1.5">{t('Mobile Number')}</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full h-11 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 text-[14px] text-[#172B4D] focus:outline-none focus:bg-white focus:border-[#102A43]"
                  />
                </div>
              </div>

              {/* Saved Addresses Editor */}
              <div className="space-y-3 pt-2 border-t border-[#E2E8F0]">
                <div className="text-[14px] font-semibold text-[#102A43]">{t('Saved Addresses')}</div>
                {savedAddresses.map((addr, idx) => (
                  <div key={idx} className="flex items-center justify-between gap-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 py-2.5 text-[13px]">
                    <div data-no-translate>
                      <span className="font-semibold text-[#102A43]">{addr.label}: </span>
                      <span className="text-slate-600">
                        {addr.address}{addr.city ? `, ${addr.city}` : ''}{addr.pincode ? ` (${addr.pincode})` : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSavedAddresses(savedAddresses.filter((_, i) => i !== idx))}
                      className="text-red-600 hover:text-red-700 cursor-pointer p-1"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <select
                    value={newAddress.label}
                    onChange={(e) => setNewAddress({ ...newAddress, label: e.target.value })}
                    className="h-10 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3 text-[13px] text-[#172B4D]"
                  >
                    <option value="Home">Home</option>
                    <option value="Work">Work</option>
                    <option value="Other">Other</option>
                  </select>
                  <input
                    type="text"
                    value={newAddress.address}
                    onChange={(e) => setNewAddress({ ...newAddress, address: e.target.value })}
                    placeholder="Street / Landmark"
                    className="sm:col-span-2 h-10 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3 text-[13px] text-[#172B4D]"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newAddress.city}
                      onChange={(e) => setNewAddress({ ...newAddress, city: e.target.value })}
                      placeholder="City"
                      className="w-full h-10 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3 text-[13px] text-[#172B4D]"
                    />
                    <button
                      type="button"
                      onClick={handleAddAddress}
                      className="h-10 px-3 rounded-xl bg-[#102A43] text-white text-[13px] font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={savingProfile}
                className="h-11 px-6 rounded-xl bg-[#FF8A3D] hover:bg-[#f97316] text-white text-[14px] font-semibold cursor-pointer disabled:opacity-50 transition-colors"
              >
                {savingProfile ? 'Saving...' : t('Save Changes')}
              </button>
            </form>
          ) : section === 'payments' ? (
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-5 shadow-xs">
              <h2 className="text-[18px] font-bold text-[#102A43]">{t('Payment History')}</h2>
              {loadingPayments ? (
                <div className="py-8 flex items-center justify-center gap-2 text-slate-500">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>{t('Loading...')}</span>
                </div>
              ) : payments.gateway_payments.length === 0 && payments.wallet_transactions.length === 0 ? (
                <div className="py-8 text-center text-[13px] text-slate-500 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0]">
                  No payment transactions recorded yet.
                </div>
              ) : (
                <div className="space-y-4">
                  {payments.gateway_payments.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-[13px] font-semibold text-slate-600">Gateway &amp; Booking Payments</h3>
                      {payments.gateway_payments.map((p) => (
                        <div key={`gw-${p.id}`} className="flex flex-wrap items-center justify-between gap-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3.5 text-[13px]">
                          <div>
                            <div className="font-semibold text-[#172B4D]">
                              {p.purpose.replace('_', ' ')} · <span data-no-translate className="font-mono">{p.reference}</span>
                            </div>
                            <div data-no-translate className="text-[11px] text-slate-500 font-mono">
                              {p.provider} · {p.provider_payment_id || p.provider_order_id}
                            </div>
                          </div>
                          <div className="text-right">
                            <div data-no-translate className="font-mono font-bold text-[#102A43]">₹{Number(p.amount).toFixed(2)}</div>
                            <div className="text-[11px] font-medium capitalize text-emerald-700">{p.status}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {payments.wallet_transactions.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-[13px] font-semibold text-slate-600">Wallet Ledger</h3>
                      {payments.wallet_transactions.map((tx) => (
                        <div key={`w-${tx.id}`} className="flex flex-wrap items-center justify-between gap-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3.5 text-[13px]">
                          <div>
                            <div className="font-medium text-[#172B4D]">{tx.description}</div>
                            <div data-no-translate className="text-[11px] text-slate-500 font-mono">
                              {new Date(tx.created_at).toLocaleString('en-IN')}
                            </div>
                          </div>
                          <div data-no-translate className={`font-mono font-bold ${tx.tx_type === 'debit' ? 'text-red-600' : 'text-emerald-700'}`}>
                            {tx.tx_type === 'debit' ? '-' : '+'}₹{Number(tx.amount).toFixed(2)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : section === 'notifications' ? (
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-4 shadow-xs">
              <h2 className="text-[18px] font-bold text-[#102A43]">{t('Notifications')}</h2>
              {loadingNotifs ? (
                <div className="py-8 flex items-center justify-center gap-2 text-slate-500">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>{t('Loading...')}</span>
                </div>
              ) : notifications.length === 0 ? (
                <div className="py-8 text-center text-[13px] text-slate-500 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0]">
                  No notifications yet. Ticket confirmations, alerts, and security updates appear here.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {notifications.map((n) => (
                    <div key={n.id} className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[14px] font-semibold text-[#102A43]">{n.title}</span>
                        <span data-no-translate className="text-[11px] font-mono text-slate-500">
                          {new Date(n.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                        </span>
                      </div>
                      <p className="text-[13px] text-slate-600 whitespace-pre-line">{n.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : section === 'password' ? (
            <form onSubmit={handleChangePassword} className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-4 max-w-lg shadow-xs">
              <h2 className="text-[18px] font-bold text-[#102A43]">{t('Change Password')}</h2>
              <div>
                <label className="block text-[13px] font-medium text-[#172B4D] mb-1.5">Current password</label>
                <PasswordInput
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Enter current password"
                  ariaLabel="Current password"
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[#172B4D] mb-1.5">New password</label>
                <PasswordInput
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  ariaLabel="New password"
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-[#172B4D] mb-1.5">{t('Confirm password')}</label>
                <PasswordInput
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  ariaLabel="Confirm new password"
                />
              </div>
              <button
                type="submit"
                disabled={changingPw}
                className="h-11 px-6 rounded-xl bg-[#102A43] hover:bg-[#163656] text-white text-[14px] font-semibold cursor-pointer disabled:opacity-50 transition-colors"
              >
                {changingPw ? 'Updating...' : t('Change Password')}
              </button>
            </form>
          ) : (
            /* Account Settings + Preferred Language */
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-[18px] font-bold text-[#102A43]">{t('Account Settings')}</h2>
                  <p className="text-[13px] text-slate-600">
                    Choose your preferred display language. Saved to your account and remembered across sessions.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectorOpen(true)}
                  className="h-9 px-4 rounded-xl bg-[#102A43] text-white text-[13px] font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <Languages className="w-4 h-4 text-[#38BDF8]" />
                  <span>{currentLanguage.nativeName}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                {SUPPORTED_LANGUAGES.map((item) => {
                  const selected = item.code === lang;
                  return (
                    <button
                      key={item.code}
                      type="button"
                      onClick={() => {
                        setLang(item.code);
                        setFeedback({ type: 'success', text: `Language updated to ${item.name} (${item.nativeName}).` });
                      }}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        selected
                          ? 'bg-[#102A43] border-[#102A43] text-white'
                          : 'bg-[#F8FAFC] border-[#E2E8F0] hover:border-[#38BDF8] text-[#172B4D]'
                      }`}
                    >
                      <div className="text-[14px] font-semibold">{item.nativeName}</div>
                      <div className={`text-[11px] ${selected ? 'text-[#38BDF8]' : 'text-slate-500'}`}>{item.name}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

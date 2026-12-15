import React, { useState, useEffect } from 'react';
import { Wallet, QrCode, ShieldCheck, AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { authApi, paymentsApi } from '../api';

const DIGITAL_CHANNELS = [
  { id: 'Google Pay', method: 'google_pay', label: 'Google Pay' },
  { id: 'PhonePe', method: 'phonepe', label: 'PhonePe' },
  { id: 'Paytm', method: 'paytm', label: 'Paytm' },
  { id: 'BHIM UPI', method: 'bhim', label: 'BHIM UPI' },
  { id: 'Card / NetBanking', method: 'card', label: 'Card / NetBanking' },
];

/**
 * Shared verified payment selector with:
 * 1) Strict Wallet Balance Check (blocks payment if walletBalance < amount)
 * 2) Admin Merchant UPI QR generation for exact payable amount
 * 3) Mandatory 12-digit UTR / Bank Ref + Paid Amount cross-verification via /api/payments/cross-verify-utr/
 */
export default function VerifiedPaymentSection({
  amount,
  walletBalance,
  paymentMode,
  onPaymentModeChange,
  onVerificationChange,
  allowCash = false,
}) {
  const numericAmount = Number(amount || 0);
  const numericWallet = Number(walletBalance ?? 0);
  const hasSufficientWallet = numericWallet >= numericAmount && numericAmount > 0;
  const shortfall = Math.max(0, numericAmount - numericWallet);

  const [paymentApp, setPaymentApp] = useState('Google Pay');
  const [qrData, setQrData] = useState(null);
  const [loadingQr, setLoadingQr] = useState(false);
  const [utrInput, setUtrInput] = useState('');
  const [paidAmountInput, setPaidAmountInput] = useState(() => numericAmount.toFixed(2));
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState(null);
  const [verifyError, setVerifyError] = useState('');

  useEffect(() => {
    setPaidAmountInput(numericAmount.toFixed(2));
    setVerifyResult(null);
    setVerifyError('');
  }, [numericAmount]);

  useEffect(() => {
    if (paymentMode === 'wallet') {
      onVerificationChange?.({
        ready: hasSufficientWallet,
        payment_method: 'wallet',
        payment_app: 'Raftaar Wallet',
        utr_number: '',
        paid_amount: numericAmount.toFixed(2),
      });
    } else if (paymentMode === 'cash' && allowCash) {
      onVerificationChange?.({
        ready: true,
        payment_method: 'cash',
        payment_app: 'Cash on Arrival',
        utr_number: '',
        paid_amount: numericAmount.toFixed(2),
      });
    } else {
      const ch = DIGITAL_CHANNELS.find((c) => c.id === paymentApp) || DIGITAL_CHANNELS[0];
      onVerificationChange?.({
        ready: Boolean(verifyResult?.verified),
        payment_method: ch.method,
        payment_app: ch.id,
        utr_number: verifyResult?.utr_number || utrInput.trim().toUpperCase(),
        paid_amount: paidAmountInput,
        verification_id: verifyResult?.verification_id || '',
      });
    }
  }, [
    paymentMode,
    hasSufficientWallet,
    numericAmount,
    allowCash,
    paymentApp,
    verifyResult,
    utrInput,
    paidAmountInput,
  ]);

  useEffect(() => {
    if (paymentMode !== 'digital' || numericAmount <= 0 || paymentApp === 'Card / NetBanking') {
      if (paymentApp === 'Card / NetBanking') setQrData(null);
      return;
    }
    let cancelled = false;
    setLoadingQr(true);
    authApi
      .generateWalletQr(numericAmount.toFixed(2), paymentApp)
      .then((res) => {
        if (!cancelled) setQrData(res);
      })
      .catch(() => {
        if (!cancelled) setQrData(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingQr(false);
      });
    return () => {
      cancelled = true;
    };
  }, [paymentMode, paymentApp, numericAmount]);

  const handleCrossVerify = async () => {
    setVerifyError('');
    setVerifyResult(null);
    const ch = DIGITAL_CHANNELS.find((c) => c.id === paymentApp) || DIGITAL_CHANNELS[0];
    setVerifying(true);
    try {
      const res = await paymentsApi.crossVerifyUtr({
        payment_method: ch.method,
        payment_app: ch.id,
        utr_number: utrInput.trim(),
        expected_amount: numericAmount.toFixed(2),
        paid_amount: paidAmountInput,
      });
      setVerifyResult(res);
    } catch (err) {
      setVerifyError(err.message || 'Automated UTR cross-verification failed');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Mode Switcher */}
      <div className={`grid ${allowCash ? 'grid-cols-3' : 'grid-cols-2'} gap-2.5 text-[13px]`}>
        <button
          type="button"
          onClick={() => onPaymentModeChange('wallet')}
          className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
            paymentMode === 'wallet'
              ? 'border-[#0f766e] bg-[#f0fdfa] text-[#0f766e]'
              : 'border-[#111827]/15 bg-white text-[#4b5565] hover:bg-[#f5f7fa]'
          }`}
        >
          <div className="font-semibold flex items-center gap-1.5">
            <Wallet className="w-4 h-4 shrink-0" />
            <span>Raftaar Wallet</span>
          </div>
          <div className="text-[11px] font-mono mt-0.5">
            Bal: ₹{numericWallet.toFixed(2)} {hasSufficientWallet ? '✓' : '(Low)'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onPaymentModeChange('digital')}
          className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
            paymentMode === 'digital'
              ? 'border-[#0f766e] bg-[#f0fdfa] text-[#0f766e]'
              : 'border-[#111827]/15 bg-white text-[#4b5565] hover:bg-[#f5f7fa]'
          }`}
        >
          <div className="font-semibold flex items-center gap-1.5">
            <QrCode className="w-4 h-4 shrink-0" />
            <span>UPI QR / Card</span>
          </div>
          <div className="text-[11px] opacity-85 mt-0.5">Pay &amp; Auto-Verify UTR</div>
        </button>

        {allowCash && (
          <button
            type="button"
            onClick={() => onPaymentModeChange('cash')}
            className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
              paymentMode === 'cash'
                ? 'border-[#0f766e] bg-[#f0fdfa] text-[#0f766e]'
                : 'border-[#111827]/15 bg-white text-[#4b5565] hover:bg-[#f5f7fa]'
            }`}
          >
            <div className="font-semibold">Pay Cash</div>
            <div className="text-[11px] opacity-85 mt-0.5">Pay driver on arrival</div>
          </button>
        )}
      </div>

      {/* Wallet Balance Verification Panel */}
      {paymentMode === 'wallet' && (
        <div
          className={`p-3.5 rounded-xl border text-[12px] flex items-start gap-2.5 ${
            hasSufficientWallet
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {hasSufficientWallet ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          )}
          <div>
            {hasSufficientWallet ? (
              <>
                <div className="font-semibold">Wallet Balance Verified</div>
                <div>
                  ₹{numericAmount.toFixed(2)} will be deducted from ₹{numericWallet.toFixed(2)} (Remaining: ₹
                  {(numericWallet - numericAmount).toFixed(2)}).
                </div>
              </>
            ) : (
              <>
                <div className="font-semibold">
                  Insufficient Wallet Balance — Short by ₹{shortfall.toFixed(2)}
                </div>
                <div>
                  You have ₹{numericWallet.toFixed(2)} in your wallet, but this booking requires ₹
                  {numericAmount.toFixed(2)}. Recharge your wallet in My Bookings or pay directly via{' '}
                  <button
                    type="button"
                    onClick={() => onPaymentModeChange('digital')}
                    className="underline font-semibold cursor-pointer"
                  >
                    UPI QR / Card + UTR
                  </button>
                  .
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Digital Payment + QR + Automated UTR Cross-Verification */}
      {paymentMode === 'digital' && (
        <div className="bg-[#f5f7fa] border border-[#111827]/[0.1] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-[#111827] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#0f766e]" />
              Step 1: Choose Payment App &amp; Pay Exact Amount
            </span>
            <span className="font-mono text-[13px] font-bold text-[#0f766e]">₹{numericAmount.toFixed(2)}</span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {DIGITAL_CHANNELS.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => {
                  setPaymentApp(ch.id);
                  setVerifyResult(null);
                  setVerifyError('');
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                  paymentApp === ch.id
                    ? 'bg-[#0b0d14] text-white border-[#0b0d14]'
                    : 'bg-white text-[#4b5565] border-slate-200 hover:bg-slate-100'
                }`}
              >
                {ch.label}
              </button>
            ))}
          </div>

          {paymentApp !== 'Card / NetBanking' ? (
            <div className="bg-white rounded-xl p-3 border border-slate-200 flex items-center gap-3">
              {loadingQr ? (
                <div className="w-24 h-24 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                  <Loader2 className="w-5 h-5 animate-spin text-[#0f766e]" />
                </div>
              ) : qrData?.qr_data_url ? (
                <img
                  src={qrData.qr_data_url}
                  alt="Merchant UPI QR"
                  className="w-24 h-24 rounded-lg border border-slate-200 shrink-0"
                />
              ) : null}
              <div className="text-[12px] space-y-1 min-w-0">
                <div className="font-semibold text-[#111827]">Scan &amp; Pay via {paymentApp}</div>
                <div className="font-mono text-[#0f766e] truncate">
                  UPI ID: {qrData?.admin_upi_id || '6202126937@mbk'}
                </div>
                <div className="text-[#4b5565]">
                  Pay exact <span className="font-mono font-bold text-[#111827]">₹{numericAmount.toFixed(2)}</span> to{' '}
                  <span className="font-mono font-semibold">6202126937@mbk</span> and enter your 12-digit UTR
                  below to verify your payment.
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-xl p-3 border border-slate-200 text-[12px] text-[#4b5565]">
              Pay <span className="font-mono font-bold text-[#111827]">₹{numericAmount.toFixed(2)}</span> via your Debit
              / Credit Card or NetBanking and enter your 10–22 character Bank Transaction ID below.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="text-[11px] font-medium text-[#4b5565] block mb-1">Paid Amount (₹)</label>
              <input
                type="number"
                step="0.01"
                value={paidAmountInput}
                onChange={(e) => {
                  setPaidAmountInput(e.target.value);
                  setVerifyResult(null);
                  setVerifyError('');
                }}
                className="w-full h-9 bg-white border border-slate-300 rounded-lg px-2.5 text-[13px] font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="text-[11px] font-medium text-[#4b5565] block mb-1">
                {paymentApp === 'Card / NetBanking' ? 'Bank / Card Transaction Ref' : '12-Digit UPI UTR Number'}
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={utrInput}
                  onChange={(e) => {
                    setUtrInput(e.target.value.toUpperCase());
                    setVerifyResult(null);
                    setVerifyError('');
                  }}
                  placeholder={paymentApp === 'Card / NetBanking' ? 'e.g. TXN8829104431' : 'e.g. 433519842761'}
                  className="flex-1 h-9 bg-white border border-slate-300 rounded-lg px-2.5 text-[13px] font-mono uppercase"
                />
                <button
                  type="button"
                  disabled={verifying || !utrInput.trim()}
                  onClick={handleCrossVerify}
                  className="h-9 px-3 bg-[#111827] hover:bg-[#1f2937] text-white text-[12px] font-semibold rounded-lg cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {verifying ? 'Checking...' : 'Verify UTR'}
                </button>
              </div>
            </div>
          </div>

          {verifyError && (
            <div className="bg-red-50 border border-red-200 text-red-800 rounded-lg px-3 py-2 text-[12px] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{verifyError}</span>
            </div>
          )}

          {verifyResult?.verified && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg px-3 py-2 text-[12px] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">{verifyResult.message}</div>
                <div className="font-mono text-[11px] text-emerald-800">
                  Verification ID: {verifyResult.verification_id}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

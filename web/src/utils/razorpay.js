const RAZORPAY_SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js';

let scriptPromise = null;

export function loadRazorpayScript() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Razorpay Checkout requires a browser environment.'));
  }
  if (window.Razorpay) {
    return Promise.resolve(window.Razorpay);
  }
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${RAZORPAY_SCRIPT_URL}"]`);
      if (existing) {
        existing.addEventListener('load', () => resolve(window.Razorpay));
        existing.addEventListener('error', () => reject(new Error('Failed to load Razorpay Checkout SDK.')));
        return;
      }
      const script = document.createElement('script');
      script.src = RAZORPAY_SCRIPT_URL;
      script.async = true;
      script.onload = () => {
        if (window.Razorpay) resolve(window.Razorpay);
        else reject(new Error('Razorpay SDK loaded but window.Razorpay is unavailable.'));
      };
      script.onerror = () => {
        scriptPromise = null;
        reject(new Error('Failed to load Razorpay Checkout SDK. Check your internet connection.'));
      };
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

/**
 * Open Razorpay Checkout modal for a server-created order and resolve with
 * { razorpay_order_id, razorpay_payment_id, razorpay_signature }.
 */
export async function openRazorpayCheckout(orderPayload) {
  const Razorpay = await loadRazorpayScript();

  return new Promise((resolve, reject) => {
    let settled = false;
    const rzp = new Razorpay({
      key: orderPayload.key_id,
      amount: orderPayload.amount_paise,
      currency: orderPayload.currency || 'INR',
      name: orderPayload.name || 'Raftaar Travel',
      description: orderPayload.description || 'Travel Booking Payment',
      order_id: orderPayload.order_id,
      prefill: orderPayload.prefill || {},
      theme: {
        color: '#0f766e',
      },
      handler: (response) => {
        settled = true;
        resolve({
          razorpay_order_id: response.razorpay_order_id,
          razorpay_payment_id: response.razorpay_payment_id,
          razorpay_signature: response.razorpay_signature,
        });
      },
      modal: {
        ondismiss: () => {
          if (!settled) {
            settled = true;
            reject(new Error('Payment cancelled before completion.'));
          }
        },
      },
    });

    rzp.on('payment.failed', (resp) => {
      if (!settled) {
        settled = true;
        const msg = resp?.error?.description || resp?.error?.reason || 'Razorpay payment failed.';
        reject(new Error(msg));
      }
    });

    rzp.open();
  });
}

let razorpayScriptPromise = null;

export function loadRazorpayCheckoutScript() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Checkout can only open in a browser.'));
  }
  if (typeof window.Razorpay === 'function') {
    return Promise.resolve(window.Razorpay);
  }
  if (!razorpayScriptPromise) {
    razorpayScriptPromise = new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-razorpay-checkout="true"]');
      if (existing) {
        existing.addEventListener('load', () => resolve(window.Razorpay), { once: true });
        existing.addEventListener('error', () => reject(new Error('Could not load Razorpay checkout script.')), { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.dataset.razorpayCheckout = 'true';
      script.onload = () => {
        if (typeof window.Razorpay === 'function') {
          resolve(window.Razorpay);
        } else {
          razorpayScriptPromise = null;
          reject(new Error('Razorpay checkout failed to initialize.'));
        }
      };
      script.onerror = () => {
        razorpayScriptPromise = null;
        reject(new Error('Network error loading Razorpay checkout. Check your connection or browser blocker.'));
      };
      document.head.appendChild(script);
    });
  }
  return razorpayScriptPromise;
}

export async function openRazorpayProCheckout({ order, user }) {
  const RazorpayCtor = await loadRazorpayCheckoutScript();
  const label =
    order.billingCycle === 'monthly'
      ? 'Active Trader Pro · Monthly (₹499/mo)'
      : 'Active Trader Pro · Annual (₹3,999/yr)';

  return new Promise((resolve, reject) => {
    const rzp = new RazorpayCtor({
      key: order.keyId,
      amount: order.amount,
      currency: order.currency || 'INR',
      name: 'pulse intraday',
      description: label,
      order_id: order.orderId,
      prefill: {
        name: user?.displayName || undefined,
        email: user?.email || undefined,
      },
      notes: {
        planTier: 'PRO',
        billingCycle: order.billingCycle || 'annual',
      },
      theme: {
        color: '#0071e3',
      },
      handler: (paymentResult) => {
        resolve(paymentResult);
      },
      modal: {
        ondismiss: () => {
          reject(new Error('Checkout cancelled before payment completion.'));
        },
      },
    });

    rzp.on('payment.failed', (failure) => {
      reject(new Error(failure?.error?.description || 'Payment failed inside Razorpay checkout.'));
    });

    rzp.open();
  });
}

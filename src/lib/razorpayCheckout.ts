let loadingScript: Promise<boolean> | undefined;

export function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if ('Razorpay' in window) return Promise.resolve(true);
  if (loadingScript) return loadingScript;

  loadingScript = new Promise<boolean>((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    const fail = () => {
      window.clearTimeout(timeout);
      script.remove();
      loadingScript = undefined;
      resolve(false);
    };
    const timeout = window.setTimeout(fail, 12_000);
    script.onerror = fail;
    script.onload = () => {
      if (!('Razorpay' in window)) return fail();
      window.clearTimeout(timeout);
      resolve(true);
    };
    document.body.appendChild(script);
  });
  return loadingScript;
}

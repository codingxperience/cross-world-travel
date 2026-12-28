import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";

// Never embed card entry in the app WebView. Closing the browser triggers an
// authenticated status check, even when the customer cancels or loses signal.
export async function openCheckout(link: string, returnPage: string) {
  const url = new URL(link);
  if (url.origin !== "https://checkout.stripe.com" || url.protocol !== "https:" ||
      url.pathname === "/" || url.pathname.startsWith("//") || url.username || url.password) {
    throw new Error("Could not open secure checkout. Check payment status in My trips.");
  }
  if (!Capacitor.isNativePlatform()) {
    window.location.assign(url.href);
    return;
  }

  const listener = await Browser.addListener("browserFinished", () => {
    void listener.remove();
    const target = "#" + returnPage + "?payment=return";
    if (window.location.hash.split("?")[0] === "#" + returnPage) {
      window.dispatchEvent(new Event("checkout-closed"));
    } else {
      window.location.hash = target;
    }
  });
  try {
    await Browser.open({ url: url.href });
  } catch (error) {
    await listener.remove();
    throw error;
  }
}

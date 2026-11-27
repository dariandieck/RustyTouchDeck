/**
 * Short haptic tick. Android: Vibration API. iOS Safari has no Vibration API; toggling a
 * native switch control (`<input type="checkbox" switch>`, iOS 17.4+) produces a system
 * haptic. Apple may restrict this (reportedly from iOS 26.5), so it's best effort.
 */
let iosSwitch: HTMLLabelElement | null = null;

export function haptic(ms = 10): void {
  if (typeof navigator.vibrate === 'function') {
    navigator.vibrate(ms);
    return;
  }
  try {
    if (!iosSwitch) {
      iosSwitch = document.createElement('label');
      iosSwitch.setAttribute('aria-hidden', 'true');
      iosSwitch.style.cssText = 'position:fixed;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      input.tabIndex = -1;
      iosSwitch.appendChild(input);
      document.body.appendChild(iosSwitch);
    }
    iosSwitch.click();
  } catch {
    /* no haptics available */
  }
}

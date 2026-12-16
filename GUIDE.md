# Getting started

## On the PC

After installing, RustyTouchDeck runs in the background. It has no window, only a tray icon in the Windows taskbar. Right-click the icon for its menu:

- **Open `address`:** the first line shows the URL of the deck, for example `https://192.168.178.24:8420`. Click it to open the URL in your default browser. You can also double-click the tray icon. This URL is referred to as `ADDRESS` later in this guide.
- **Edit configuration:** opens the settings file `config.toml` in Notepad. It holds the password, the port, how many devices may be signed in at once, the SignalRGB effects, the programs, files and scripts your buttons may start, and which actions and web addresses devices are allowed to use at all. Comments in the file explain each setting. Changes apply as soon as you save the file, only a new port needs a restart.
  - **Password:** the line `password = "..."` at the top. It is generated on the first start. You can change it there; all signed-in devices are signed out then.
- **Open data folder:** opens `%APPDATA%\RustyTouchDeck` with the settings, layouts, images, sounds, certificates and the log file.
- **Devices:** lists every signed-in device, with its name, browser and when it was last used. Click a device to sign it out. **Sign out all devices** does this for every device at once.
- **Start with Windows:** with the check mark, RustyTouchDeck starts when you sign in to Windows. This is enabled by default. Click to turn it off.
- **Trust certificate on this PC:** lets a browser on this PC open the deck without a warning, see [Browser on the PC](#browser-on-the-pc-optional).
- **Restart:** starts RustyTouchDeck again, for example after the PC got a new IP address or after changing the port.
- **Quit:** ends RustyTouchDeck. Devices can't reach the deck anymore.

## Phones and tablets

The phone and the PC must be in the same network (the same Wi-Fi or router).

RustyTouchDeck uses a secure connection (HTTPS). The app makes its own certificate on your PC. Your phone does not know this certificate yet, so it shows a warning. You fix this once per device: install the certificate and trust it. After that, the deck opens without warnings, works as an app on the home screen and can keep the screen on.

### iPhone and iPad

1. Open the **Settings** app, go to **Apps > Safari** and turn off **Not Secure Connection Warning** (under Privacy & Security). Otherwise Safari may refuse to open the address before the certificate is installed. You turn it back on in step 10.
2. Open **Safari** (other browsers can't install certificates on iPhone).
3. Go to `ADDRESS/rootCA.crt`, for example `https://192.168.178.24:8420/rootCA.crt`.
4. Safari warns "This Connection Is Not Private". This is expected the first time. Tap **Show Details**, then **visit this website**, then **Visit Website**.
5. Safari asks to download a configuration profile. Tap **Allow**, then **Close**.
6. Open the **Settings** app. Tap **Profile Downloaded** near the top. If you don't see it, go to **General > VPN & Device Management** and tap the RustyTouchDeck profile.
7. Tap **Install**, enter your passcode, and tap **Install** again. Then tap **Done**.
8. Go to **Settings > General > About > Certificate Trust Settings** (at the very bottom).
9. Turn on **RustyTouchDeck CA** and tap **Continue**.
10. Go to **Settings > Apps > Safari** and turn **Not Secure Connection Warning** on again. The deck doesn't need it off anymore.
11. Close Safari completely, open it again and go to `ADDRESS`. No warning should appear now.
12. Optional, for a full-screen app: tap the **Share** button, then **Add to Home Screen**.

### Android

The names of the menus differ a little between phone makers. If you can't find a menu, open **Settings** and search for **CA certificate**.

1. Open **Chrome**.
2. Go to `ADDRESS/rootCA.crt`, for example `https://192.168.178.24:8420/rootCA.crt`.
3. Chrome warns "Your connection is not private". This is expected the first time. Tap **Advanced**, then **Proceed**. No setting needs to be changed for this.
4. The file `RustyTouchDeck-rootCA.crt` is downloaded. If Android says it can't install it from there, that's fine: continue with the next step.
5. Open the **Settings** app and go to the certificate menu:
   - **Google Pixel and most phones:** **Security & privacy > More security settings > Encryption & credentials > Install a certificate > CA certificate**
   - **Samsung:** **Security and privacy > More security settings > Install from device storage > CA certificate**
6. Tap **Install anyway**. Confirm with your PIN, pattern or password (Android asks you to set one if you have none).
7. Pick the file `RustyTouchDeck-rootCA.crt` from your **Downloads**.
8. Close Chrome completely, open it again and go to `ADDRESS`. No warning should appear now.
9. Optional, for a full-screen app: tap the **⋮** menu, then **Add to Home screen** (or **Install app**).

Firefox on Android does not use certificates you install yourself. Use Chrome.

## Browser on the PC (optional)

A browser on the PC itself shows the same warning. You can live with it: click **Advanced**, then **Continue** each time. Or let Windows trust the certificate once:

1. Right-click the RustyTouchDeck icon in the taskbar and click **Trust certificate on this PC**.
2. Windows asks if you want to install the certificate. Click **Yes**.
3. Close the browser completely and open it again.

The check mark in the menu shows that it is trusted. Click the entry again to remove the trust.

## Good to know

- **Sign in:** open `ADDRESS` and enter the password. The first time you sign in on a device, the PC shows a window. Click **Allow** there and type the code it shows on your device.
- **New address:** if the PC gets a new IP address, restart RustyTouchDeck (right-click the tray icon, **Restart**). The certificate is renewed on every start, your devices don't need to do anything.
- **Home screen app on iPhone:** the app and Safari are separate.
- **Remove the certificate:** iPhone: **Settings > General > VPN & Device Management**, tap the profile, **Remove Profile**. Android: **Encryption & credentials > User credentials** (Samsung: **View security certificates > User**).
- **Safety:** the certificate only works for addresses in your home network. It can't be used to fake other websites.

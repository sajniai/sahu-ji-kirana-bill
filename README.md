# साहू जी किराना · Bill Generator

A small, mobile-first bill generator for **Sahu Ji Kirana**, for personal use on a phone.
It is a plain static site (HTML, CSS, JavaScript) with no dependencies and no build step. After the first load it also works offline from the browser cache.

**Live app:** https://sajniai.github.io/sahu-ji-kirana-bill/

## How to use

1. **क्रं. / Bill No.** is filled in automatically and goes up by 1 for each new bill. **दिनांक / Date** is set to today (DD/MM/YYYY). You can change either one.
2. Enter **ग्राहक का नाम / Customer Name**.
3. For each item, enter **Item / सामान** (English or Hindi, e.g. `Toor`, `मीरची`), **Quantity (kg)** (decimals like `0.5` or `2.5` are fine) and **Rate (₹/kg)**. The line amount (Qty × Rate) updates as you type. Tap **＋ Add Item**.
4. Use **✎ बदलें** to edit an item or **🗑 हटाएं** to remove it.
5. Tap **बिल बनाएं / Generate Bill** to see the bill in the style of the shop's paper slip.

### On the bill screen

| Button | What it does |
| --- | --- |
| ⬇ Download | Saves the bill as a PNG image |
| ↗ Share | Opens the phone's share sheet with the bill PNG (for WhatsApp and similar apps). If sharing files isn't supported, it shares the bill as text or downloads the image instead |
| 🖨 Print | Prints only the bill slip |
| ✎ Edit | Goes back to the form so you can change this bill |
| ＋ New Bill | Clears the form and moves to the next bill number |

**पुराने बिल / Recent Bills** (at the bottom of the form) keeps the last 100 bills on this phone. Tap one to open it again.

## Data

Everything is stored only in the browser's `localStorage` on the phone (`sjk_next_bill_no`, `sjk_bill_history`, `sjk_known_items`). Nothing is sent to a server. Clearing the browser's site data will erase the saved bills and reset the bill number.

## Files

- `index.html`: page structure
- `styles.css`: mobile-first styling, paper-slip bill design, print styles
- `app.js`: bill logic, localStorage, canvas PNG rendering, sharing

## Install on your phone

The app is an installable Progressive Web App (PWA). Once installed, it opens full-screen from its own home-screen icon and works offline.

- **Android (Chrome):** open the live link, then tap **📲 Install App · इंस्टॉल करें** in the green header, or use Chrome's menu → **Install app** / **Add to Home screen**.
- **iPhone (Safari):** open the live link in Safari, tap **Share** (⬆️), then **Add to Home Screen**. A short hint in the app explains these steps.

`sw.js` caches the app files. It tries the network first for the page, CSS and JS, so updates show up automatically when online, and it falls back to the cached copy when offline. Bills stay in `localStorage` on the phone.

<p align="center"><img src="assets/logo.svg" width="96" alt="DrawReel লোগো"></p>

<h1 align="center">DrawReel</h1>

<p align="center">কোডে আঁকা ভিডিও এডিট করার ছোট Windows অ্যাপ।<br>
<a href="README.md">English</a></p>

<p align="center"><img src="assets/trailer.webp" width="720" alt="DrawReel trailer"><br>
<a href="https://github.com/Ratul345/DrawReel/raw/main/assets/trailer.mp4">শব্দসহ ট্রেলার ডাউনলোড করুন</a></p>

লেখা আর আঁকার কোড আপনি বা কোনো AI লেখে। DrawReel সেটা দেখায়, হাতে ঠিক করতে দেয়, আর MP4 বানায়।

## কেন বানানো হলো

ছোটখাটো ঠিকঠাকের জন্য যেন AI-কে বলতে না হয়, তাই DrawReel বানানো। ছবির কিছু সরানো, লেখা বদলানো বা সময় মেলানো অ্যাপেই নিজে করে নিন। এতে টোকেন নষ্ট হয় না, বড় কাজের জন্য থেকে যায়।

## যা যা পারে

- খাড়া 9:16 (Reels, Shorts) আর চওড়া 16:9 (YouTube)
- টাইমলাইনে ভাগ, কপি, ছোট-বড়, আনডু, রিডু
- ছবির যেকোনো জিনিসে ক্লিক করে সরানো, ছোট-বড়, ঘোরানো, লুকানো
- সাবটাইটেল, শিরোনাম, থাম্বনেইল
- নিজে থেকে তৈরি মিউজিক, ভয়েসের সময় আস্তে হয়ে যায়
- কমান্ড লাইন আর MCP সার্ভার, তাই AI দিয়েও বানানো যায়
- ইংরেজি বা বাংলা (View মেনু)

## লাগবে

- Windows 10 বা 11 (WebView2 সহ)
- [FFmpeg](https://ffmpeg.org/), `PATH`-এ থাকতে হবে
- বিল্ড করতে: [Rust](https://rustup.rs/) আর Visual Studio C++ build tools

## ডাউনলোড

[Releases](https://github.com/Ratul345/DrawReel/releases/latest) থেকে সর্বশেষ zip নামিয়ে খুলুন, তারপর `DrawReel.exe` চালান।

## বিল্ড ও চালানো

```powershell
.\build.ps1
```

```powershell
.\DrawReel.exe
```

`DrawReel.exe` আর `drawreel-cli.exe` একই ফোল্ডারে রাখতে হবে। `ui/` বদলালে আবার বিল্ড করুন।

## শর্টকাট

Space = চালু/বন্ধ, ← → = এক ফ্রেম (Shift দিলে এক সেকেন্ড), S = ভাগ, Ctrl+D = কপি, Delete = মুছুন, Ctrl+Z / Ctrl+Y = আনডু / রিডু, Ctrl+স্ক্রল = টাইমলাইন জুম।

## AI দিয়ে বানানো

অ্যাপের **MCP** মেনু থেকে আপনার AI-এর সেটিং কপি করুন। কমান্ড দেখতে `drawreel-cli.exe help`, AI-দের গাইড [ai/AGENTS.md](ai/AGENTS.md)।

## সাবধান

প্রজেক্টের `scenes.js` আসলে প্রোগ্রাম কোড, খুললেই চলে। **শুধু বিশ্বস্ত মানুষের প্রজেক্ট খুলুন।**

## লাইসেন্স

[MIT](LICENSE)।

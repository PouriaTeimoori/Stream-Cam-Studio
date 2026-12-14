STREAM CAM STUDIO — راهنمای راه‌اندازی
=====================================

این پروژه دو صفحه دارد:
- index.html: کنترل پنل روی کامپیوتر شما (Control Desk)
- output.html: خروجی تمیز 1920×1080 برای Lightstream Browser Source

کنترل‌ها:
- زوم، جابه‌جایی X/Y با اسلایدر یا Drag روی پیش‌نمایش
- چرخش، Flip افقی/عمودی
- Crop چهار طرف
- روشنایی، کنتراست و اشباع رنگ
- ذخیره/بارگذاری یک Preset در همان مرورگر

نکته: فیلترهای CSS روی تصویر iframe اعمال می‌شوند. Sharpness/Gamma/White Balance در این نسخه وجود ندارند.
Crop لبه‌ها را می‌بُرد؛ برای پر کردن فضای خالی، پس از Crop مقدار Zoom را بیشتر کنید.

مرحله ۱ — ساخت Firebase
-----------------------
1) به https://console.firebase.google.com بروید و یک پروژه بسازید.
2) در Project Overview یک Web App اضافه کنید (آیکون </>).
3) تنظیمات firebaseConfig را کپی کنید.
4) در منوی Build > Authentication > Sign-in method، گزینه Anonymous را فعال کنید.
5) در Build > Realtime Database یک دیتابیس بسازید.
6) آدرس Database URL را هم از صفحه دیتابیس بردارید.

مرحله ۲ — تنظیم پروژه
---------------------
فایل firebase-config.js را باز کنید و مقادیر نمونه را با مقادیر پروژه خودتان عوض کنید.
مقدار databaseURL باید دقیقاً آدرس Realtime Database خودتان باشد.

اگر Firebase Auth خطای unauthorized-domain داد، در Authentication > Settings > Authorized domains دامنه‌ای را که Live Server استفاده می‌کند اضافه کنید (مثلاً 127.0.0.1).

قوانین پیشنهادی Realtime Database:
----------------------------------
این قوانین اجازه خواندن عمومی (برای صفحه خروجی Lightstream) و نوشتن فقط به کاربران واردشده (برای کنترل پنل) را می‌دهد.
مسیر داده‌ها با یک room code تصادفی و طولانی جدا شده است.

{
  "rules": {
    "rooms": {
      "$room": {
        ".read": true,
        ".write": "auth != null"
      }
    }
  }
}

توجه امنیتی: لینک خروجی شامل room code است؛ آن را عمومی منتشر نکنید. هرکسی که room code را بداند می‌تواند تنظیمات آن اتاق را بخواند. چون Anonymous Auth فعال است، این قوانین برای پروژه شخصی/آزمایشی مناسب‌اند و به‌تنهایی مالکیت انحصاری کنترل پنل را تضمین نمی‌کنند. اگر لینک لو رفت، یک room جدید بسازید و از قواعد محدودکننده‌تر با UID اختصاصی کنترل پنل استفاده کنید.

مرحله ۳ — اجرای Control Desk
----------------------------
1) کل پوشه پروژه را در VS Code با File > Open Folder باز کنید.
2) در Live Server روی Go Live بزنید.
3) صفحه index.html باز می‌شود.
4) در Source Setup، لینک VDO.Ninja VIEW گوشی را وارد کنید و Apply Source بزنید.
   نمونه فرمت: https://vdo.ninja/?view=YOUR_ID
   برنامه cleanoutput و transparent را اضافه می‌کند.

مرحله ۴ — میزبانی عمومی برای Lightstream
-----------------------------------------
Lightstream نمی‌تواند localhost یا فایل محلی را باز کند؛ صفحه output.html باید روی یک دامنه HTTPS عمومی باشد.

راه ساده:
- کل پوشه را در یک GitHub repository قرار دهید.
- در تنظیمات repository > Pages، انتشار از branch اصلی و پوشه root را فعال کنید.
- پس از انتشار، آدرس output.html چیزی شبیه این می‌شود:
  https://USERNAME.github.io/REPOSITORY/output.html

در Control Desk:
- فیلد PUBLIC OUTPUT PAGE URL را با آدرس عمومی output.html پر کنید.
- دکمه COPY LIGHTSTREAM URL را بزنید.
- آدرس کپی‌شده را در Lightstream از Add Layer > 3rd Party Integrations > Browser Source وارد کنید.
- ابعاد لایه را 1920×1080 یا 16:9 قرار دهید.

مرحله ۵ — تست
-------------
1) Control Desk را روی کامپیوتر باز نگه دارید.
2) خروجی عمومی را در یک تب مرورگر جداگانه باز کنید و بررسی کنید تصویر و تغییرات همگام می‌شوند.
3) وقتی تست درست بود، همان URL را در Lightstream قرار دهید.

عیب‌یابی
--------
- FIREBASE NOT CONFIGURED: فایل firebase-config.js هنوز با اطلاعات واقعی پر نشده.
- PERMISSION_DENIED: Anonymous Auth فعال نیست یا قوانین دیتابیس درست تنظیم نشده.
- خروجی خالی است: لینک VIEW را بررسی کنید، سپس مطمئن شوید output URL دارای ?room=... است.
- تصویر در Preview هست ولی در Lightstream نیست: URL باید HTTPS عمومی باشد و دامنه میزبان باید اجازه iframe شدن توسط Lightstream را بدهد.
- اگر تغییرات به خروجی نمی‌رسند: هر دو صفحه باید از یک Firebase project و دقیقاً یک room code استفاده کنند.

مستندات رسمی:
Firebase Web setup: https://firebase.google.com/docs/database/web/start
Anonymous Auth: https://firebase.google.com/docs/auth/web/anonymous-auth
Lightstream Browser Source: https://support.golightstream.com/hc/en-us/articles/28995958800537-What-is-a-Browser-Source-layer
VDO.Ninja iframe: https://docs.vdo.ninja/guides/iframe-api-documentation


Build 01.1 — Noise Softening
----------------------------
در بخش Image اسلایدر Noise Softening اضافه شده است.
این گزینه یک blur بسیار ظریف روی خروجی اعمال می‌کند تا دانه‌های ریز کمتر به چشم بیایند؛
نویز سنسور را واقعاً حذف نمی‌کند و ممکن است جزئیات پوست و مو را نیز کمی نرم کند.
از 0 شروع کنید و فقط در صورت نیاز 0.15 تا 0.25 پیکسل را امتحان کنید.
اگر تصویر تار شد، مقدار را صفر کنید.

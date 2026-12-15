# APK–Web integration v1
Code: six uppercase ASCII letters/digits, generated with Web Crypto.
Entry: https://komarudingalasta.github.io/pakkom-exambro/apk-entry.html#CODE
The entry page authenticates with Firebase and performs a server-only document get on apkAccessCodes/{CODE}. No list for students. Rules must enforce active and server-time window. HTTPS destination only, no credentials in URL. Never put destination in APK configuration.
Admin creates codes with transaction collision protection and can revoke. Existing exam collections untouched.
This is a convenience access mechanism, not a secret URL guarantee. Six-character codes require rate limiting for adversarial use; production rollout blocked until abuse controls and rules are verified. No paid services without approval.
APK must not claim successful validation before server response. Existing Link and Web modes unchanged. Test expired, disabled, unknown, offline, collision, unauthorized list and admin writes.

// scripts/alert-keys.ts — makes the pair of keys alerts are signed with, to paste
// into .env once. New keys mean everybody has to turn alerts on again.
//
//   npm run alerts:keys
import { generateVAPIDKeys } from "web-push";

const { publicKey, privateKey } = generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}`);

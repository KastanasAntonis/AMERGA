# Security Specification & Payload-First TDD (`ΕΡΓΟΝ` Licensing)

## 1. Data Invariants
1. **Default Deny:** Any path outside `/admins/{adminId}`, `/users/{userId}`, `/licenses/{licenseCode}` is strictly denied.
2. **Role Integrity:** Only the bootstrapped admin (`KastanasAntonis@gmail.com` with `email_verified == true`) or an existing `/admins/{uid}` record can create, list, suspend, delete, or unbind licenses. Normal users can never self-assign `role == 'admin'` on `/users/{userId}` or create `/admins/{uid}`.
3. **Atomic Activation Guarantee (`getAfter`):** A user can only bind `activeLicenseCode` on `/users/{userId}` if the referenced `/licenses/{licenseCode}` exists after the batch with `status == 'active'` and `assignedUid == request.auth.uid`.
4. **Serial Confidentiality:** Non-admin users can never `list` all `/licenses`. They may only `get` a specific `/licenses/{licenseCode}` by exact serial code if it is `'available'` or already owned by them, and may only `list` `/licenses` where `resource.data.assignedUid == request.auth.uid`.
5. **PII Isolation:** `/users/{userId}` contains `email` and is readable only by its owner (`userId == request.auth.uid`) or an admin (`isAdmin()`).
6. **Immutable Ownership & Timestamps:** `createdAt`, `uid`, `code`, and `createdByUid` cannot be modified after creation. `createdAt` on create and `updatedAt` on update must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Admin Escalation on Create:** Normal user writes `/users/{uid}` with `role: "admin"` -> `PERMISSION_DENIED`.
2. **Unverified Admin Email Spoof:** User with matching email but `email_verified: false` reads `/licenses` list -> `PERMISSION_DENIED`.
3. **Serial Scraping (`list` all licenses):** Normal user executes `getDocs(collection(db, "licenses"))` without `assignedUid == uid` filter -> `PERMISSION_DENIED`.
4. **Shadow Field Injection on Profile:** Normal user adds `isPremiumBypass: true` to `/users/{uid}` -> `PERMISSION_DENIED` (`hasOnly` rejection).
5. **Forged `activeLicenseCode` Without Batch:** Normal user sets `activeLicenseCode: "ERGON-FAKE-0000-0001"` on `/users/{uid}` without activating the license doc -> `PERMISSION_DENIED` (`getAfter` check fails).
6. **Hijack Already-Active Serial:** User B attempts to claim `/licenses/{code}` whose existing status is `'active'` (owned by User A) -> `PERMISSION_DENIED`.
7. **Extend Own Expiration During Activation:** User activates a 14-day trial serial and passes `expiresAt` 10 years in the future -> `PERMISSION_DENIED` (bounded by `durationDays`).
8. **Forge Own `assignedUid`:** User A activates `/licenses/{code}` with `assignedUid: "userB"` -> `PERMISSION_DENIED`.
9. **Customer Creates New Serial:** Normal user attempts `setDoc(doc(db, "licenses", "ERGON-1111-2222-3333"), ...)` -> `PERMISSION_DENIED`.
10. **Oversized ID Poisoning:** Attacker queries/writes `/users/<1500-char-string>` -> `PERMISSION_DENIED` (`isValidId` fails).
11. **PII Leak Cross-User Read:** User A calls `getDoc(doc(db, "users", userB_uid))` -> `PERMISSION_DENIED`.
12. **Timestamp Backdating:** User creates `/users/{uid}` with client-forged `createdAt` in 2020 -> `PERMISSION_DENIED` (`createdAt == request.time`).

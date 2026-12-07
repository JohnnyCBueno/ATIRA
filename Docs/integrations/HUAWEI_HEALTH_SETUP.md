# HUAWEI Health connector setup

## What this connector can provide

The current connector boundary supports HUAWEI ID OAuth, minimum read scopes for steps, heart rate, sleep, and activity, plus normalized workout-record import. Workout-route access is a separate opt-in location scope and is disabled by default.

A route is not continuous phone location. It can exist only when an outdoor workout was recorded with location data and HUAWEI Health makes the trajectory available to the authorized app.

## Developer-console prerequisite

1. Create or select the ATIRA project in HUAWEI Developers/AppGallery Connect.
2. Enable Account Kit and apply for Health Service Kit.
3. Select only the test read scopes ATIRA currently uses: steps, heart rate, sleep, and activity.
4. Register this exact development redirect URI:

   `http://127.0.0.1:43123/oauth/huawei/callback`

5. Ensure **Sync data to cloud** is enabled in the HUAWEI Health app.
6. Copy the OAuth client ID and client secret. Do not paste either into source control.

Test scopes currently support up to 100 users. Formal verification is a later release step.

## Review outcome and pinned release route

The first Health Service Kit application for the server product `LYON` (Huawei app ID `119064747`) was rejected on 25 September 2026. Huawei's reviewer gave four actionable reasons:

1. An individual developer must first release an app through AppGallery and attach proof of that release.
2. An individual developer cannot request Huawei's sensitive health-data category.
3. Sign-in-free authorization is sensitive and was not justified for ATIRA.
4. The one-year historical-data request did not include a sufficient usage scenario.

Do not resubmit the same permission set. The pinned path is:

1. Build and release a genuine ATIRA Android companion through AppGallery.
2. Use the ATIRA product name consistently rather than `LYON` where Huawei permits the existing product to be renamed; otherwise create the correctly named Android product.
3. For the individual-developer application, request read-only access only to steps, distance, calories, intensity/activity, and workout/activity records.
4. Request one month of historical activity initially and explain its use for ATIRA's first 28-day personal-pattern baseline.
5. Remove write scopes, workout routes, sign-in-free authorization, blood glucose, blood pressure, SpO2, heart-health, and pulmonary-function permissions from the first submission.
6. Supply the AppGallery listing, consent-flow screenshots, public privacy policy, and a field-by-field data-use explanation.
7. Pursue sleep and detailed heart-rate access later through a verified enterprise developer account, requesting only the fields actually implemented by ATIRA.

The Android companion is not a throwaway approval shell: it should become the Android location collector, phone-sensor host, Health Connect boundary, and Huawei authorization surface. Until Huawei grants test rights, the connector remains implemented but must report `permission_required`; there is no supported personal-data bypass.

## Local alpha configuration

Set credentials only in the PowerShell session used to start the desktop app:

```powershell
$env:ATIRA_HUAWEI_CLIENT_ID='your-client-id'
$env:ATIRA_HUAWEI_CLIENT_SECRET='your-client-secret'
npm run desktop:app:dev
```

To additionally request workout trajectories:

```powershell
$env:ATIRA_HUAWEI_INCLUDE_WORKOUT_ROUTES='true'
```

ATIRA will show the requested permissions on the HUAWEI authorization screen. Route permission must remain optional and separately explained.

## Security boundary and current limitations

- The client secret stays in the desktop companion process and is never returned to the renderer or placed in the authorization URL.
- OAuth uses a random state value and PKCE challenge.
- In the packaged Windows app, access and refresh tokens are stored in an AES-256-GCM encrypted session file. Its key is protected by Electron `safeStorage` (Windows DPAPI), using the same device-local key boundary as collector evidence.
- In browser/development collector mode without the protected key, tokens deliberately remain memory-only and disappear when the companion stops. ATIRA never falls back to plaintext token persistence.
- Expiring access tokens are refreshed automatically. A rejected or invalid refresh authorization returns the connector to a reconnect-required state rather than repeatedly sending a dead credential.
- Disconnect removes the local authorization session but leaves already imported observations intact. Historical deletion remains a separate, explicit action.
- Workout import is implemented first because Huawei documents its cloud endpoint and route samples. Sleep, continuous heart-rate, and step sample-query endpoints still need their provider-specific query implementation after real authorization is available.
- Revoking permission in HUAWEI Health must leave ATIRA usable with reduced coverage and must not delete previously imported local history without a separate user deletion action.

## While service review is pending

The OAuth/session machinery can be built and tested without pretending the requested health permissions are live. Do not attempt personal authorization until the Health Service Kit product shows the approved test rights. After approval, add the personal HUAWEI ID as a test user if the console requires it, enable **Sync data to cloud** in the HUAWEI Health phone app, configure the local credentials, and use **Connect HUAWEI Health** under You.

# Enable account deletion for Community Guesser

The Pages build contains the account menu and recovery endpoint. The deletion option becomes available after Pages has the private service binding and the first scheduled Worker run has connected to D1 successfully.

1. In Firebase Authentication, enable **Email link (passwordless sign-in)** for the existing email provider. Confirm that the production Pages domain is authorized.
2. In Google Cloud, create a dedicated service account in the `community-guesser` project and grant the Identity Platform permissions `firebaseauth.users.sendEmail` and `firebaseauth.users.delete`. Store its JSON key as the Worker secret `FIREBASE_SERVICE_ACCOUNT`.
3. Deploy `worker/account-deletion/wrangler.toml` from the repository root with Wrangler. Add the `DB` binding in the Worker's dashboard to the same **production** D1 database used by Community Guesser Pages. The 15-minute cron should be enabled. Keep the Worker without a public URL.
4. In the production Pages project, add the service binding `ACCOUNT_DELETION` pointing to `community-account-deletion`. Redeploy Pages. Check that the schedule has run successfully before testing with a disposable account.
5. Test the live flow with a disposable account. Schedule deletion, check that the profile no longer appears in searches or rankings, open the email and restore the account. To test permanent deletion before the 30 days elapse, use a separate D1 database and Firebase project with test data.

The recovery email is sent before hiding the profile. Firebase email links can expire during the 30-day window. An account holder can sign in and request a replacement until their deadline. The Worker retries overdue deletions if Firebase or D1 fails. Historical guest scores with no surviving account association cannot be attributed to an account during cleanup.

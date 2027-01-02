# Card pushes to the fork's own iPhone builds

`inf:devices:push` answers the new optional field `own`, `"ready"` or `"no-key"`, to a registration whose grant one of the fork's own iPhone builds wrote: whether this computer holds the Apple push key it sends their pushes with (docs/phone-push.md, "The fork's own iPhone builds").
The registration keeps its shape: such a grant has the relay's own form, with the build's name in place of the relay's signature.
A computer without this change answers no `own`, so one of these builds says that computer needs an update; that computer posts one card to the relay, which refuses the grant, and then forgets the registration.
An App Store or Android app is answered as before.

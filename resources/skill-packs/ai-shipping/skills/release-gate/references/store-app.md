# A web app in an app store

How to put a web product you already run into Google Play as a native shell that loads the live site, and what to settle first for the App Store. Learned on one product, a desktop-and-phone agent product: a Capacitor shell, live on Google Play since `2026-12-23`. Store rules were read at the source on `2026-12-23` unless a line says otherwise. They change by year and by region, so read the linked page again before relying on one.

## Settle these before the store build

Each can cost days or another build when it is found at submission.

1. **Choose the developer account's type before opening it.** A personal Google Play account created after 13 November 2023 must run a closed test before production: 12 testers, opted in for 14 days running ([testing requirement](https://support.google.com/googleplay/android-developer/answer/14151465)).
   - An organization account needs a D-U-N-S number, which is free and can take up to 30 days ([requirements](https://support.google.com/googleplay/android-developer/answer/13628312)). Check whether the company already has one.
   - A personal account can become an organization, never the reverse. Google asks you to wait 72 hours after the change before submitting a new app ([the change](https://support.google.com/googleplay/android-developer/answer/16260648)). For this product the closed-test requirement disappeared at once (observed `2026-12-19`).
2. **Read the policies for features the app must have, not only forms you must fill.**
   - An app that generates content with AI lets people report it without leaving the app ([AI-generated content](https://support.google.com/googleplay/android-developer/answer/13985936)). This product found that on submission day, and it took about three hours to build, plus a review and an email provider.
   - An app where people create an account offers account deletion inside the app and at a web address ([account deletion](https://support.google.com/googleplay/android-developer/answer/13327111)). Deletion covers what belongs to that person alone, not only the sign-in: stored data, any machine or disk, and a plan they pay for themselves. An organization stays for its other members, with its data and plan. Its last administrator, even one alone in it, first hands it over or confirms closing it and ending its plan.
   - New apps and updates target a recent Android version: API level 36 since 31 August 2026 ([target level](https://support.google.com/googleplay/android-developer/answer/11926878)).
3. **Decide what the app says about paying, and check every place a free user meets a limit.** Look at the quota screen, the refusal when linking a device, the account menu and the identity provider's own billing tab. On Google Play, an app that sells nothing inside may name your website in plain text. It may not link to a purchase or urge one ([payments](https://support.google.com/googleplay/android-developer/answer/10281818)).
4. **Prepare the reviewer's account first, because every update is reviewed again.** Reviewers need a sign-in that works with a password alone, from a new device, and data that shows the product working.
   - Test it from a fresh browser on another network. An identity provider's new-device check can ask for an emailed code; turn that off for this one user, never for everyone.
   - Whatever the product needs running, such as a linked machine, stays online for the review. Cap its spending, and keep the owner's own accounts off it.
   - Before each later submission, check that the account still does what the instructions say.
5. **Decide on Android App Links before the first store build.** Without them, a link or QR code to your site opens the browser, not the installed app. Adding them later takes a new build and another review.

## The shell

- **The shell's list of allowed sites is a trust list.** Capacitor gives its native bridge to every origin in `allowNavigation`, and its cookie plugin returns HttpOnly cookies to them (read in its source, `2026-12-02`). Never list a host that serves other people's pages, such as a hosting provider's wildcard domain. Google Play treats a bridge that loads untrusted content as a violation ([device and network abuse](https://support.google.com/googleplay/android-developer/answer/9888379)).
- **Production is the default address, and the store build drops development hosts.** A shell pointed at development looks the same until someone signs in.
- **Test every sign-in method inside the shell.** Hosts missing from the list open in the system browser, so the session lands there and the app never signs in. Google refuses its own sign-in inside an embedded web view ([OAuth policy](https://developers.google.com/identity/protocols/oauth2/policies)). Hide that button in the shell, or sign in through the system browser and return by a deep link.
- **A web deploy changes the app with no store release.** Only the shell's own parts need a new build: the allowed sites, the user agent, icons, plugins and permissions. So a page never requires a newer shell than the one installed: it checks for the feature and works without it.
- **Know that Capacitor's docs call `server.url` and `allowNavigation` "not intended for use in production"** ([config](https://capacitorjs.com/docs/config)). This product shipped with both and Google approved it. Bundling the pages into the app is the alternative, at the price of a store release for each change.
- **The offline page's retry opens the site's address.** One that reloads itself never reconnects. Launch with no network, reconnect and press it, on a device or an emulator.
- **Keep the upload key outside every repository, with an offline copy.** With Play App Signing, Google holds the app's own key and can reset a lost upload key ([app signing](https://support.google.com/googleplay/android-developer/answer/9842756)). The package name is permanent, and every upload needs a higher version code.

## Who does what

| The agent | The owner |
|---|---|
| Builds and signs the app, renders the icons and generates the screenshots from the real screens with a script | Signs in, and types every password and code |
| Fills and saves every form and draft: listing, data safety, content rating, audience, advertising ID, countries | Pays, proves identity, accepts terms, changes the account type |
| Drafts the data-safety answers from what the code collects, with the basis for each | Sends the app for review, and presses Publish |

In the Play Console, save part-way through long forms and never scroll sideways: Chrome's swipe back dropped an unsaved form. Add screenshots one at a time, since a batch lands in the order the uploads finish (both observed in December 2026).

## Going live

- **Turn managed publishing on before submitting, and plan for it not to hold.** Google says it can't be used for an app's first publish ([managed publishing](https://support.google.com/googleplay/android-developer/answer/9859654)). This product's first approval did wait for the Publish press; it had been on internal testing for two weeks, which may be why.
- **The site's store links sit behind a switch, turned on once the public listing answers.** Here it answered about four minutes after Publish, while the store's own search took longer.
- **Give the owner a range for the review, not a date.** The first review took about three days, and Google's dialog said typically within seven, sometimes longer.
- **With managed publishing on, every later change also waits for the press**, a new screenshot included.

## The App Store

Nothing here has been through Apple's review yet. The rules are from the [review guidelines](https://developer.apple.com/app-store/review/guidelines/), last updated 16 October 2026.

- **Settle how the app earns money before building it.** Under 3.1.3(b), people may use what they bought on your website only if it is also sold as an in-app purchase. The exemption for free companion apps, 3.1.3(f), names four kinds of tool: VoIP, cloud storage, email and web hosting. Outside the United States storefront, the app can't link to another way to pay without an entitlement.
- **A third-party sign-in obliges you to offer a private one too.** That option limits data to name and email, and lets people hide their address (4.8). Email-only sign-in avoids the question.
- **A shell that only repackages the website risks rejection** (4.2). List what the app adds over the browser before you start.
- **Account deletion is inside the app** (5.1.1(v)), and the reviewer gets a demo account with the backend running (2.1).

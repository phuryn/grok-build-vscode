# Give your agents the Product Engineering skills

A skill is a set of instructions that an agent loads when a job calls for it.
These skills tell your agents how to research an idea, build an app, review a
change and ship it. You add them once, and every agent you connected can use
them in all your projects.

## What you need

- **AFK Pilot 5.2.0 or later**, with **Coding** turned on: Settings → General →
  **Use this app for** → **Coding**.
- **At least one connected agent.** An agent you connect later gets the skills
  too.

To open Settings, press the gear below the project list. In VS Code, press **+** in
the message box, then **Settings**.

## Try it

1. Open Settings → General and find **Product Engineering skills**.
2. Press **Add all**. To leave some out, press **Choose packs**, untick those and
   press the blue **Add** button.

   ![Settings, General: the five packs of Product Engineering skills with their checkboxes and the Add button](../screenshots/skill_packs.webp)

3. Wait until the row says **Added** and **New chats have them.**
4. Start a **new chat**. A chat that was already open doesn't get them.
5. Ask for the job in your own words. The agent picks the skill. Try one:

   > Review the change you just made and tell me what could break for a customer.

   > I have an idea: customers can save their favourite products. Is it worth
   > building? Research it, then show me what you would build.

   > Rewrite this email so that it doesn't sound like AI.

To be sure an agent uses one skill, name it: "Use the code-review skill on my
last commit." You can also type `/` in the message box and part of the name. In
Claude the names start with the pack, such as `/ai-shipping:code-review`. In
Codex, typing `/` and picking a skill inserts a mention such as `$code-review`.

## What is in each pack

| Pack | Good for |
|---|---|
| **Product** | Is this worth building? Market and competitor research, what to propose next |
| **Shipping** | Code review, independent review, security and performance audits, tests, release checks |
| **App stack** | Web apps on Next.js, Supabase and Clerk: sign-in, email, MCP servers, monitoring, legal pages |
| **Agent setup** | Rules your agents keep, a status board for long jobs, handing over to a new chat |
| **Humanizer** | Text that doesn't read as AI, with every fact kept |

Shipping, App stack and Agent setup use each other's skills. They work alone, but
do less. With **Shipping**, your agents also review changes before you deploy,
which uses more of their limits.

Four skills start only when you name them:

| Skill | What it does |
|---|---|
| `start-here` (Product) | Tells you the next step for an idea, a change, a bug or a release |
| `ship-check` (Shipping) | Runs all the checks before a release and puts them in one report |
| `handover` (Agent setup) | Writes what a new chat needs to carry on your work |
| `retro` (Agent setup) | Turns what went wrong in a chat into a better setup |

## Change or remove them

Press **Change** in the same row. Tick or untick packs and press **Save**. Untick
all of them and the button says **Remove all**. AFK Pilot updates the skills when
the app updates. If you edited a skill yourself, your version stays.

You can do this from your phone too. The skills are saved on the computer that
runs your agents, in the agents' own folders, so the same agents have them in a
terminal.

## If it doesn't work

- **The row isn't there.** Turn on Coding first.
- **The agent doesn't know the skill.** Start a new chat. DeepSeek has skills in
  its Default harness, not in Minimal.
- **"… kept existing skills with the same names."** You already had a skill with
  that name, and AFK Pilot left yours alone. Rename or remove your folder, then
  press **Change** and **Try again**.
- **"… didn't get the packs you already have as Codex plugins."** You installed
  these packs in Codex yourself, and Codex uses those. Agents that share the same
  skills folder don't get a second copy.
- **"… its program wasn't found on this computer."** Install that agent's program
  or connect it again in Settings → Providers.
- **"… couldn't get some skills because the computer couldn't save them."** Press
  **Change**, then **Try again**.

The skills are open source:
[phuryn/product-engineering](https://github.com/phuryn/product-engineering).

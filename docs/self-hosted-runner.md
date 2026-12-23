# Plan: running our GitHub checks on this computer

A plan only (D-314; reason D-308). Nothing is installed, registered or created. Web pages and this computer were read on 2026-12-23, 03:20 to 03:45 EST. The user approves every step in section 10.

## 0. In short
- **Recommendation: pay GitHub, with a hard limit, and keep this plan as plan B.** At today's test time a pull-request update costs about $0.16. A runner here is free of fees, but it needs a virtual machine,
  a token, upkeep, 7 GB of the memory the agents use, and a computer that is on.
- **If it is built: a small virtual machine that is thrown away after each job**, inside a second WSL distribution that lives on C:. A separate Linux user is not enough (section 2).
- **Two things need attention even without a runner:** any program in the agents' WSL can start Windows programs **as administrator** (section 2), and the agents' GitHub login can make the repository public (section 5).

## 1. Is it free and allowed?
| Question | Answer | Source, read 2026-12-23 |
|---|---|---|
| Fee for an own runner, private repository | **None today.** "Self-hosted runners" are on the list of usage that "remains free" | docs.github.com, "GitHub Actions billing" |
| A fee per minute? | Announced on 2025-12-16 ($0.002 a minute from 2026-03-01, according to news sites), then: "We're **postponing** the announced billing change for self-hosted GitHub Actions to take time to re-evaluate" | github.blog changelog 2025-12-16; resources.github.com, "Pricing changes for GitHub Actions" |
| Is a new date set? | None found. It can come back: at $0.002 our 20-minute run would cost 4 cents | same, and two searches |
| Do the terms forbid it? | No. Forbidden with any runner: mining, attacks, reselling Actions, remote desktops, burdening GitHub's servers | GitHub Terms for Additional Products and Features, "Actions" |

Other costs stay with GitHub's service: stored artifacts count against the plan (500 MB on Free). Docker Hub allows 100 downloads in 6 hours without a login, and own runners always fall under that limit.

## 2. The main danger, and four ways to separate
**What runs in a job is whatever our agents push**, plus about 1,350 npm packages. A pull request brings its own workflow file, so a job can run any command. GitHub's own warning: own runners "can be persistently compromised by untrusted code".

**Why a separate Linux user does not reach the purpose.** In this WSL every user can read `C:` (it is mounted readable for all) and can start Windows programs, which then run as the Windows user; today that
was measured as **administrator with full rights**, and such a program can open the agents' files as root (`wsl.exe -u root`; not tried). It also shares `127.0.0.1` with the development database, Paseo and the phone bridge.

**The workflow also ends with `docker compose down -v` and its project name is `yaarian`, the same as the development stack.** On the shared Docker it would stop those containers and delete the development database's volume. So a Docker of its own is a condition.

| A job could reach | User + rootless Docker, same WSL | Second WSL distribution + rootless Docker | Docker in a container | **Virtual machine in a second distribution** |
|---|---|---|---|---|
| Agents' files and logins, Drive login | **Yes**, through Windows programs | Not directly. As root yes: Microsoft says all distributions share kernel and devices, so root can mount the other disk | **Yes**: needs `--privileged`, which is root | No |
| Windows, files on C: and D: | **Yes** | No, if `interop` and `automount` are off | Yes, as root | No |
| Development database, Paseo, phone bridge on `127.0.0.1` | **Yes** | **Yes**, the network is shared | Partly | No, if blocked (below) |
| Home network | Yes | Yes | Yes | No, if blocked |
| The development Docker | No, if not in its group | No | **Yes** | No: another machine |
| Clash of ports with development | **Yes** | **Yes** | Avoidable | No |
| GitHub | The job's own read-only token | same | same | same |
| Memory; disk | about 4 GB; on D: | about 4 GB; on C: possible | about 4 GB; on D: | **7 GB; up to 45 GB on C:** |
| Work for the user | Small | Medium | Small | **Largest** |

**Recommended: the virtual machine.** Windows 11 Home has no Hyper-V manager. But WSL here offers `/dev/kvm` with nested virtualisation, so QEMU can run inside a second distribution `yaarian-ci`:
- **Three layers:** the job is in a virtual machine; QEMU runs as a user without rights; that distribution has `interop` and `automount` off. The agents' distribution is not changed at all.
- **Network:** the virtual machine has its own `127.0.0.1`. By default a guest reaches the host's `127.0.0.1` through the gateway address, so that must be closed twice: `passt --no-map-gw`, and `IPAddressDeny=` for
  loopback and all private ranges on the systemd service. Only the public internet remains (GitHub, npm, Docker Hub, PyPI).
- VirtualBox on Windows would also separate well, but it needs memory outside WSL: Windows had 5.6 GB free.

**It must fail, never fall back to the development Docker.** The virtual machine has no path to that socket. In addition its Docker carries the label `yaarian-ci=1`, and the start hook (section 3) stops the job unless
`docker info` shows that label and there is no `/run/WSL`. So a runner started by mistake in the agents' distribution from the same setup fails before the first step.

## 3. Clean for each job
GitHub offers one-job runners ("just in time"): they take at most one job and are then removed. A small **starter** in `yaarian-ci`, outside the virtual machine, repeats:
1. Is a job waiting for our label? If not, wait a minute.
2. **Is the repository still private?** (section 6) Is there enough memory and disk (section 7)?
3. Ask GitHub for a one-job configuration and start the virtual machine from the frozen image with `qemu -snapshot`: everything it writes goes to a temporary file, never into the image.
4. **Start hook** (`ACTIONS_RUNNER_HOOK_JOB_STARTED`): runs before the job's first step; any exit code but 0 fails the job. It checks the Docker label, the repository name, no fork, and again that the repository is private.
5. The job ends, the machine switches off, the temporary file is gone. Limits: 3 minutes without a job, 45 minutes in all.

| Survives between jobs | Safe? |
|---|---|
| The frozen image: Ubuntu, Docker, the three pinned images, the runner program | Yes: no job can write to it. The user renews it monthly, because GitHub requires a recent runner program |
| Containers, volumes, `node_modules`, npm and uv folders | Do not survive |
| GitHub's own cache (npm, uv), filled by the workflow | As today: a job on a branch can fill it for later runs of that branch. `npm ci` checks every package against the lockfile |

The difference from GitHub's machine: the same laptop underneath, and an image that we keep ourselves. A break-out from QEMU would still land in a user without rights in `yaarian-ci`.

## 4. No collision
- The workflow uses `127.0.0.1` ports 5432, 6379, 7880, 7881 and 7882; development uses the same ones now. **The tests have them written in:** `scripts/e2e-backend.ts`, `e2e-media.ts`, `e2e-smoke.ts`, the defaults in
  `services/backend/src/config.ts`, and `backend.test.ts` expects exactly `ws://localhost:7880`. Other ports would mean other tests.
- In the virtual machine the ports are free, because the network is its own. **So nothing changes in the compose file, the environment or the tests.** I found no test that names a container such as `yaarian-postgres-1`.
- The phone-test server (17880, 17881) is on the other side of the same wall. In the tests 17881 is only a made-up value.

## 5. Tokens
| Token | Made by | Lives where | Valid | Can do |
|---|---|---|---|---|
| Starter's token: fine-grained, **this repository only**, "Administration: write" and "Actions: read" | the user, on github.com | `/etc/yaarian-ci/token`, root only, in `yaarian-ci` | 90 days | Much: also change settings, visibility, or delete the repository. GitHub has no smaller right for this |
| One-job configuration | the starter | the virtual machine | one job | Take one job |
| `GITHUB_TOKEN` of the job | GitHub | the job | the job | Read the repository (`contents: read`) |

- **No job can read the starter's token**: it is never inside the virtual machine.
- **Can an agent read it? Today I cannot promise that it cannot.** An agent can start `wsl.exe`, which normally opens any distribution as root. Only switching off `interop` in the agents' distribution closes that; the earlier plan in
  `~/projects/agent-isolation` already calls that required.
- **It would give an agent nothing new.** The `gh` login that all agents share is an administrator of this repository with the rights `repo` and `workflow`. I could read the runner list with it (0 runners). By GitHub's documentation it can also
  register and remove runners, change Actions settings and variables, and **make the repository public or delete it**. An agent could register its own machine and report green checks from it.
- **Recommended in any case:** give the agents a fine-grained token for this repository without "Administration" and without "Workflows".

## 6. This repository only, never public
- **Settings:** register at the repository, not at an account. Label `yaarian-ci-vm` only. Read today and right: visibility private; workflows from fork pull requests **off**; no secrets sent to them; default token read-only;
  one collaborator, the owner. To change: allow only the actions we use (today "all").
- **Who can start a job:** whoever can push or open a pull request here, so the user and every agent. Forks cannot.
- **The guard:** before each start the starter asks `https://api.github.com/repos/<owner>/<repo>` **without a token**. 404 means a stranger cannot see it. With the token, `private` must also be `true`. **200 without a token means public:**
  the starter writes a stop file and never starts again until the user removes it. Any other answer: no start.
- **Before the job, not after:** a runner exists only for a waiting job and for 3 minutes at most, and the start hook asks once more before the first step. What remains is the time of the job itself.

## 7. Limits
| | Limit | Reason |
|---|---|---|
| Memory | 6 GB for the machine, 7 GB for the service. No start below 8 GB available | WSL has 21.5 GB. Agents use 12 to 14, development containers 0.3. GitHub's machine has 8 GB, so 6 may be too little: test it |
| Processors | 4 of 16, low priority | GitHub's machine has 2 |
| Disk | Image about 10 GB, temporary at most 30 GB, all in `C:\WSL\yaarian-ci` | C: has 776 GB free, D: 324. No start below 100 GB free on C: |
| Time | The workflow's own 30 minutes; the starter's 45 | |

**Clean-up needs no deletion by an agent:** the temporary file goes when the machine stops. The distribution's disk file on C: can grow to its limit and does not shrink by itself; set that limit to 45 GB when it is made.

## 8. Speed
- **GitHub now:** the last 12 good `yaarian` runs took 20 to 24 minutes. On Dec 21 they took about 5.
- **Here:** *gap, to be filled from `docs/ci-time.md` (cbc10298), which did not exist when this was written.* A virtual machine inside WSL is slower than WSL itself; by how much is not measured. **If a run took more than 30 minutes, the check would fail**
  by its own time limit.
- **One run at a time:** two would need 14 GB. A push starts three jobs (`check` twice, `yaarian`), which then wait for each other. On Dec 21 there were 96 `yaarian` runs: at 20 minutes that is 32 hours of work for one day.
- **The agents notice** 7 GB less memory. With 14 GB in use the computer is full, and WSL starts to swap.

## 9. The change under `.github`
One line in each of the two files, merged by the user:
```yaml
    runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}
```
GitHub allows repository variables there. Names, steps and tests stay the same: `check (3.11)`, `check (3.12)`, `yaarian`.
- **Switch on:** set the repository variable `CI_RUNNER` to `yaarian-ci-vm`. **Way back in one step: delete the variable.** No pull request is needed. Jobs already waiting must be cancelled and started again.
- An open pull request gets the new line only with its next run after `main` has it. The agents' login can change this variable too (section 5).
- **Computer off or asleep before a job starts:** the pull request shows the check as waiting and cannot merge. GitHub keeps a job for **24 hours**, then it fails. Off **during** a job: the run is lost and must be started again.
- Windows is set never to sleep by itself, on mains and on battery. Closing the lid was not checked.

## 10. Steps for the user (only if you choose the runner)
**[P]** = needs administrator, root or owner rights. The scripts for steps 4 to 6 are written first as a pull request with an Opus and an Astra review, and merged by you.

| # | Step | What it changes | Check | Undo |
|---|---|---|---|---|
| 1 | **[P]** Close all WSL windows and always open WSL from a normal window, not "as administrator" | Windows programs started from WSL lose administrator rights | In WSL, `whoami.exe /groups` shows "Medium", not "High" | not needed |
| 2 | **[P]** On github.com make a fine-grained token for the agents without Administration and Workflows; sign `gh` in with it | Agents can no longer change settings or visibility | `gh api repos/<owner>/<repo>/actions/runners` is refused | sign in as before |
| 3 | In PowerShell: `wsl --import yaarian-ci C:\WSL\yaarian-ci <Ubuntu file from ubuntu.com>` | A second, empty Linux on C: | `wsl -l -v` lists it | `wsl --unregister yaarian-ci` **deletes it completely** |
| 4 | **[P]** As root in `yaarian-ci`: turn `interop` and `automount` off, install QEMU and passt, make the two users | Only that distribution | `ls /mnt/c` is empty; `cmd.exe` does not start | step 3 |
| 5 | **[P]** Build the frozen image with the reviewed script | About 10 GB on C: | Its hash is shown and noted | step 3 |
| 6 | **[P]** Install the starter, switched off, and run its self-test | A service in `yaarian-ci` | From the virtual machine `127.0.0.1:5432`, the gateway's port 5432 and your router do **not** answer; github.com does | step 3 |
| 7 | **[P]** Make the starter's token (section 5) and type it into the prompt of the setup script. Never into a chat | The starter can ask for one-job runners | The script says "repository private, token good" | Delete the token on github.com |
| 8 | **[P]** Merge the two-line change (section 9) | Nothing yet | Checks still run at GitHub | Revert it |
| 9 | **[P]** Start the starter, set `CI_RUNNER`, open one test pull request | Checks run here | All three green; development database still there: `docker volume ls` in the agents' WSL | Delete `CI_RUNNER` |
| 10 | Monthly: new image; every 90 days: new token | | The starter warns 7 days before | |

To stop everything at once: delete the variable `CI_RUNNER`, then `wsl --terminate yaarian-ci`.

## 11. What you must decide
**Question 1. Runner here, or pay?** Prices read today: Linux machine **$0.006 a minute**, each job rounded up. Free includes $12 a month (2,000 minutes). **Pro costs $4 a month and includes $18** (3,000 minutes).
One update of a pull request takes about 27 billed minutes (`yaarian` 23, `check` twice 2) = **$0.16**.

| Updates a day | A month, paid, after Pro's $18, with Pro's $4 | If the tests took 10 minutes instead of 23 |
|---|---|---|
| 10 | about $35 | about $11 |
| 20 | about $83 | about $36 |
| 40 | about $180 | about $87 |

- (a) **Recommended: pay.** Take Pro, add a payment method, and set a budget of $50 a month with "Stop usage when budget limit is reached" (enough for about 14 updates a day at today's test time). It works within minutes, brings no new danger, needs no memory, and runs jobs side by side. Pro also lets GitHub
  **protect `main`** in a private repository, which it refuses today (D-262). Shorter tests and fewer pushes save more than a runner does.
- (b) The runner of this plan. It pays off only if the bill stays near $100 a month or more after the tests are shorter. You pay with your own time, a slower computer, and a new thing that can break every merge.
- (c) Both: pay now, build the runner later without hurry.

**Question 2. Close the administrator gap now (steps 1 and 2), whatever you choose in question 1?** (a) **Recommended: yes.** (b) No.
**Question 3. Only if you build the runner: switch off `interop` for the agents' WSL too?** (a) **Recommended: yes**, otherwise an agent can reach the starter's token. What stops working: starting Windows programs from WSL, for example the backup's Windows message. (b) No.

## 12. Not verified
- That QEMU, `passt`, `IPAddressDeny` and `-snapshot` work together in a second WSL distribution. Everything in sections 2, 3 and 6 is a design from documentation. Step 6 must prove the walls before the first job.
- The time of a run here, and whether 6 GB of memory is enough. The size of the image. How soon GitHub notices that a runner is gone.
- "Administrator" was measured for programs started from this session. It depends on how WSL was opened, so another day can differ. `wsl.exe -u root` was not tried.
- Why GitHub blocks the checks now (failed payment or used-up allowance): only the user can see it. That the account is on Free follows from GitHub's answer "Upgrade to GitHub Pro".
- The $0.002 and its date come from news sites; GitHub's page now shows the postponement first. Prices for a small rented server, which would keep jobs away from this computer altogether, were not looked up.
- The bill estimates come from the run list (times of runs, not GitHub's billing). GitHub's pages say both "fails" and "is cancelled" after 24 hours.
- Whether the image needs more programs than GitHub's `ubuntu-latest` checks use. The first runs will show it.

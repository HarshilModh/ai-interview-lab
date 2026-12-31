# Hosting the public service

How to put hosted mode online by hand, in the AWS console, and how to look after it. All of it is in the region **US East (Ohio), `us-east-2`**, except the certificate, which CloudFront takes only from **US East (N. Virginia), `us-east-1`**. The region is at the top right of the console.

```
browser ── https ──> CloudFront ── private ──> one server, one container ──> Neon, E2B, AI providers
```

## The parts and what they cost

| Part | What it is for | A month |
|---|---|---|
| Server (`t4g.small`, 2 GB) | runs the app | $0 until 31 December 2027 (free trial), then about $12 |
| Its public address | lets it reach Neon, E2B and GitHub; nothing can connect to it | $3.65 |
| Its disk, 20 GB | the system and two versions of the app | $1.60 |
| CloudFront and the private way to the server | the https address | $0 up to 1 TB |
| Certificate, settings, roles | | $0 |
| Log, 2 own numbers, 2 alarms, emails | | $0 at this size |

**About $5 to $6 a month, all from the $200 credit.** The account is on AWS's Free plan, so no card is charged. That plan ends on **30 June 2027**: AWS closes the account then, unless it is changed to the Paid plan, which costs the amount above. Decide by 1 June 2027. The Free plan does without some things: only one region can be chosen in the console, and IAM has no identity providers. This guide needs neither, so there is no reason to change the plan for it. [Moving to another host](#move-to-another-host) is possible at any time, because the server keeps nothing: rounds and accounts are at Neon.

Names in AWS are part of the setup. Use exactly these: `rehearse` (server), `/rehearse/server` (log), `/rehearse/...` (settings).

For a copy of this project under another GitHub account, first put its own image name into `REPOSITORY` in `deploy/server.sh` and `IMAGE` in `.github/workflows/deploy.yml`.

## Set it up

About an hour. In this guide the address is `rehearse.example.com`; use your own everywhere.

### 1. The accounts of the public service

It gets its own, so that nothing you try on your computer can touch other people's data.

```bash
npm run secrets:hosted
```

The first run makes the file `.env.online`, which git ignores. Fill in:

- `PUBLIC_URL`: `https://rehearse.example.com`
- `DATABASE_URL`: make a new project at [Neon](https://console.neon.tech), region **AWS US East 2 (Ohio)**. Under "Connect", switch off "Connection pooling" and copy the address.
- `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`: make a new [OAuth app](https://github.com/settings/developers). Homepage: your `PUBLIC_URL`. Callback: `https://rehearse.example.com/api/auth/callback/github`.
- `E2B_API_KEY`: make a second key at [E2B](https://e2b.dev/dashboard), in the project you already use, and call it "online". The prepared images are in that project already.
- `SIGN_UPS`: `open` lets everybody make an account. With `closed` nobody can, you included, so begin with `open` (step 9).
- `CONTACT_EMAIL`: whom people can write to. Everybody can read it.

### 2. Send the settings to AWS

This uses the `aws` program with your own sign-in. It checks the settings, stores them encrypted, and prints names only.

```bash
npm run secrets:hosted
```

Check: **Systems Manager > Parameter Store** (Ohio) shows the names below `/rehearse/`, all of the type SecureString.

### 3. The log

**CloudWatch > Log groups > Create log group** (Ohio). Name `/rehearse/server`, retention **2 weeks**.

### 4. What the server may do

**IAM > Roles > Create role**

1. AWS service, use case **EC2**.
2. Permission: `AmazonSSMManagedInstanceCore`.
3. Name: `RehearseServer`.
4. Open the role, **Add permissions > Create inline policy > JSON**, paste [`deploy/aws/server-permissions.json`](../deploy/aws/server-permissions.json), name it `rehearse`.

### 5. The server

**EC2 > Launch instance** (Ohio)

| Setting | Value |
|---|---|
| Name | `rehearse` |
| Image | Amazon Linux 2023, **64-bit (Arm)** |
| Type | `t4g.small` |
| Key pair | Proceed without a key pair |
| Network | the default one, public address enabled |
| Firewall | create a security group named `rehearse`, and **remove every inbound rule** |
| Storage | 20 GB gp3, encrypted |
| Advanced: IAM instance profile | `RehearseServer` |
| Advanced: Termination protection | Enable |
| Advanced: Credit specification | **Standard** (heavy use makes it slower, not more expensive) |
| Advanced: Metadata version | V2 only |
| Advanced: Metadata response hop limit | **1** (the app cannot use the server's own rights) |
| Advanced: User data | the whole text of [`deploy/server.sh`](../deploy/server.sh) |

Check after about three minutes: select the server, **Connect > Session Manager > Connect**, then type

```bash
sudo rehearse status
```

It says `Now: nothing`, or already names a version, when there is one at GitHub. If it says "command not found", wait a minute and try again.

### 6. How a new version gets there

Nothing to set up. The server got what it needs with the "User data" of step 5. GitHub tests and builds every change of `main` and gives the image the tag `online`. The server looks at that tag every minute and changes to it. So GitHub needs no way into AWS, and no AWS key is stored there.

### 7. Hear when a new version is not online

In the repository's folder, with your address:

```bash
gh secret set PUBLIC_URL --body https://rehearse.example.com
```

After each change GitHub then waits until that address answers with the new version, and sends you an email if it does not. The address is a secret only to keep it out of the public log.

### 8. The address

**The certificate.** It must be in N. Virginia. On the Free plan the region menu does not offer that, but this address opens the right page:

```
https://us-east-2.console.aws.amazon.com/acm/certificates/list?region=us-east-2&requiredRegion=us-east-1
```

**Request > public certificate**, name `rehearse.example.com`, export disabled, DNS validation. It shows a CNAME record. Add it where the domain's DNS is managed (for a domain at Name.com: **My Domains > the domain > Manage DNS Records**):

| Type | Host | Answer |
|---|---|---|
| CNAME | the record's name **without** the domain at its end, like `_abc123.rehearse` | the record's value |

Wait until the certificate says **Issued**, usually some minutes. Leave the record there: AWS needs it every year.

**The private way to the server.** **CloudFront > VPC origins > Create VPC origin**. Name `rehearse`, origin ARN: the server, protocol **HTTP only**, port **4310**. It says "Deploying" for some minutes. Wait until it says "Deployed".

**Let CloudFront in, and nobody else.** **EC2 > Security groups > `rehearse` > Edit inbound rules > Add rule** (Ohio): Custom TCP, port `4310`, source: the security group whose name begins with `CloudFront-VPCOrigins-Service-SG`. It must be the only rule.

**The distribution.** **CloudFront > Create distribution**

| Setting | Value |
|---|---|
| Plan | pay as you go (the plans with a fixed price are not for an account on the Free plan) |
| Alternate domain name | `rehearse.example.com` |
| Origin | the VPC origin `rehearse`, HTTP, port 4310, response timeout 60 seconds |
| Viewer protocol | Redirect HTTP to HTTPS |
| Allowed methods | GET, HEAD, OPTIONS, PUT, POST, PATCH, DELETE |
| Cache policy | `CachingDisabled` |
| Origin request policy | `AllViewerAndCloudFrontHeaders-2022-06` |
| Web Application Firewall | **do not enable** (it costs money) |
| Certificate | the one you just made |
| Standard logging | off (it would store visitors' addresses) |

**Point the name to it.** Copy the distribution's domain name (`d....cloudfront.net`, without `https://`) and add a second record:

| Type | Host | Answer |
|---|---|---|
| CNAME | `rehearse` | `d....cloudfront.net` |

Until the first version is online, the address answers with an error of CloudFront. That is right.

### 9. The first version

1. At GitHub: **Actions > Deploy > Run workflow**, branch `main`. The first run ever stops with "The package is still private".
2. Open the package (your GitHub profile > **Packages** > `ai-interview-lab`) **> Package settings > Change visibility > Public**. It holds the same files as this repository and no secrets.
3. Run the workflow again. A minute or two after it ends, `sudo rehearse status` on the server shows the version. From now on this happens by itself.
4. Open your address and sign in. This makes your account.
5. If nobody else should join yet, [close sign-ups](#close-or-open-sign-ups).

### 10. The alarms

**CloudWatch > Alarms > Create alarm** (Ohio). For the first alarm choose **Create new topic** and enter your email address, then **click the link in the email you get**: without it no alarm reaches you. Use the same topic for the second one.

| Alarm | Metric | Condition |
|---|---|---|
| No answer | Rehearse > Metrics with no dimensions > `Answers`, **Minimum, 1 minute** | lower than 1; under "Additional configuration" **5 out of 5** and missing data: **treat as bad** |
| Needs the owner | Rehearse > `Alerts` (see below), Sum, 5 minutes | 1 or more, 1 out of 1; missing data: treat as good |

The words in bold are not what the form offers at first. Without them, every new version can send an email for nothing, and a server that is gone sends none.

`Answers` is sent every minute by the server, which opens the public address like a visitor does. If the server itself is gone, nothing is sent, and the alarm takes that as bad.

`Alerts` counts lines of the log. Make it before its alarm: **CloudWatch > Log groups > `/rehearse/server` > Metric filters > Create**, pattern `"[alert]"` **with the quotes**, name `alert`, namespace `Rehearse`, metric `Alerts`, value `1`. Such a line is written when the database is over 80% full, when 80% of a day's shared sandbox time is used, and when E2B refuses the key or runs nothing any more.

**Cost:** **Billing > Budgets > Create budget > Customize > Cost budget**. Monthly, $10. Under "Scope", choose **Filter specific AWS cost dimensions** and add the filter **Charge type, Excludes, Credit**, so that it counts what the credit pays too. Alert at 80% of actual cost. AWS sends an email to verify the address first.

Check: on the server (not on your computer), `sudo docker stop rehearse`. The email comes within 10 minutes. Then `sudo docker start rehearse`: after a stop by hand it does not start again by itself.

## Look after it

### See how it is used

```bash
npm run service:status
```

It shows the people, rounds and sandbox time of today beside their limits, and how full the database is. Counts only.

### Put a new version online

1. Run `npm test` and `npm run typecheck --workspaces --if-present`.
2. If the packages of a problem or the files in `sandbox/` changed, run `npm run setup:hosted` **before the merge**, with the key of the same E2B project. It makes the missing images.
3. Merge to `main`. The rest goes by itself and takes about five minutes: **Actions > Deploy** shows it. A version that does not pass the tests is not put online. Changes of documents only are skipped.

New tables are added first, then the old version stops and the new one starts. The page is away for less than a minute and connects again by itself. If the new version stops or does not answer for 90 seconds, the old one goes back online without you. It is not tried again; the next version is. The reason is in the log group `/rehearse/server`, and `sudo rehearse status` on the server says which version was tried.

To put the same version online once more, or a certain one: `sudo rehearse version ghcr.io/...@sha256:...` on the server.

### Go back to the version before

On the server (**EC2 > the server > Connect > Session Manager**):

```bash
sudo rehearse back
```

This also works when GitHub does not. The version you left is not tried again, so the server stays where you put it until the next change of `main`. Tables are only ever extended, so the version before works with the newer ones. `sudo rehearse status` shows both versions.

### Change a limit or another setting

1. Change it in `.env.online`. The names are in [`.env.example`](../.env.example).
2. `npm run secrets:hosted`
3. On the server: `sudo rehearse restart`

If the server does not start with the new setting, it goes back to the one before by itself.

### Change a secret

The same three steps. Make the new value first, and delete the old one at Neon, E2B or GitHub only after the restart. With another `REHEARSE_SECRET` everybody has to sign in and save their AI keys again.

### Close or open sign-ups

`SIGN_UPS=closed` or `open`, with the same three steps. People who have an account can always sign in.

### Play without limits yourself

`LIMIT_NOT_FOR=` with the number of your GitHub account, with the same three steps. `https://api.github.com/users/YOUR-NAME` shows it as `id`. That account can always start a round, also after the last day, and its rounds have no limit of sandbox time. What it uses still counts for the hours that everybody shares, and it costs credit at E2B.

### Give people more rounds with a promo code

`PROMO_CODE=` with 8 to 40 letters, digits, dashes or underscores, with the same three steps. Choose one that nobody guesses. Whoever enters it on the start screen may start 10 rounds a day from then on (`PROMO_ROUNDS_PER_DAY`). The other limits stay: one round at a time, and the hours that everybody shares.

To end it for everybody who used it, change the code. To have none at all, make it empty; `npm run secrets:hosted` then prints the command that removes it at AWS too. Never write the code into this repository, which everybody can read.

### Say whom people can write to

`CONTACT_EMAIL=`, with the same three steps. The address is then in the terms and the privacy policy, and somebody who has started all rounds of a day is told to write to that address with their GitHub username. Everybody can read it. To let that person play more, add the number of their account to `LIMIT_NOT_FOR`.

### Update the system

Once a month, on the server. It is away for about a minute.

```bash
sudo dnf upgrade --releasever=latest -y && sudo reboot
```

### Change the script on the server

`deploy/server.sh` is not part of a version, so that nothing at GitHub can change it by itself. After a change was merged, on the server:

```bash
curl -fsSLo /tmp/rehearse.sh https://raw.githubusercontent.com/HarshilModh/ai-interview-lab/main/deploy/server.sh && sudo bash /tmp/rehearse.sh install
```

It does not stop what runs.

## Move to another host

Any host that runs a container works; the image is public.

1. Run the image there with the settings of `.env.online` and port 4310, behind something that adds https. Before each new version run it once with the command `node --import tsx src/prepare.ts`.
2. If it is not behind CloudFront, all visitors look like one to the limit of requests without a sign-in, because only CloudFront's header is trusted.
3. Change the CNAME record of the name to the new host.
4. Give the container 60 seconds to stop.

Render's free plan needs no card, but sleeps after 15 minutes without use, and its first visitor waits about a minute.

## Remove everything

In this order, because each part holds on to the next one:

1. CloudFront: disable the distribution, wait until it is deployed, delete it.
2. CloudFront: delete the VPC origin and wait until it is gone.
3. EC2: switch off termination protection, terminate the server, delete the security group `rehearse`.
4. Certificate Manager (the address in step 8): delete the certificate. At the DNS provider: delete the two records.
5. CloudWatch: the two alarms and the log group. SNS: the topic. Billing: the budget.
6. Systems Manager: the settings below `/rehearse/`. IAM: the role `RehearseServer`.
7. GitHub: the secret `PUBLIC_URL`, the package, and the workflow **Deploy**, or it goes on making versions.

People's data is not at AWS. It is deleted with the Neon project, and the open sandboxes with the key at E2B.

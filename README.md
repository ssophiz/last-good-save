# Last Good Save

Which GPU training jobs should write checkpoints before maintenance? Last Good Save plans one shared write lane, honors mandatory saves and shows the estimated work still at risk. It runs in a browser in English or Korean. It has no connection to a cluster and issues no commands.

**AWS Amplify Your Ideas · Workplace Efficiency** · #workplace-efficiency

![Default example with a plan protecting 66 GPU-hours of the 81 at risk](docs/example.png)

## Run locally

Use Node.js 22 or later and npm. Run these commands from the repository root.

```sh
npm ci
npm test
npm run build
npm start
```

Open [the local app](http://127.0.0.1:4173/) or the address printed by the server if you set `PORT`. Stop it with Ctrl+C. Run the build again after editing the source or sample.

The build embeds [sample.json](sample.json) and produces two versions.

- `dist/` contains exactly four static files, `index.html`, `style.css`, `app.js` and `planner.js`. This is the Amplify output directory.
- `Last-Good-Save.html` is a standalone copy at the repository root. Open it directly for offline use.

## Reproduce the demo

[Watch the 49-second walkthrough](https://youtu.be/i2cN_sNSWJA) or follow the steps below.

Choose **Load example**, pin **Atlas**, then press **−20%** once with the pin still active. Select **Operator sheet** → **Print sheet** to review the handoff. The example reserves the last 30 seconds of a ten-minute window. Times below are elapsed minutes and seconds from the start.

| Scenario | Write order | Finish | Estimated GPU-hours protected |
| --- | --- | --- | ---: |
| Input order at 1,024 MiB/s | Atlas, Vector, Echo | 09:00 | 20 |
| Load example | Vela, Oriole, Vector, Prism | 09:26 | 66 |
| Require Atlas | Atlas, Prism | 09:12 | 32 |
| Require Atlas at 819 MiB/s | Vela, Atlas | 09:19 | 24 |

All seven jobs are fictional. Together they represent 81 GPU-hours at time zero. Input order is a first-fit comparison that ignores pins and skips writes that would finish late. The cost of a pin compares the plan with the best unpinned schedule at the same speed.

## Does the starting order matter?

The listed order is a particularly poor starting point. To test how much that matters, run `node docs/audit-orders.cjs` after building. The [audit](docs/audit-orders.cjs) changes only the order of the same seven unpinned jobs. For each order it independently replays the serial writes, checks the cutoffs and counts the saved GPU-minutes.

| Rule | Distinct input orders tested | Minimum GPU-hours | Median | Maximum | Orders reaching 66 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Take each job that fits | 5,040 | 15 | 39 | 66 | 20 |
| Take each job that fits, earliest deadline first | 120 | 49 | 55 | 66 | 20 |
| Plan the selection and order together | 5,040 | 66 | 66 | 66 | 5,040 |

Sorting by deadline puts Vela and Oriole first. Five jobs share the remaining cutoff, so there are 120 ways to break the tie. Keeping their original order reaches 66. Putting Reed and Echo next leaves too little time for Prism. These results describe a single example and cannot predict savings on a real cluster.

## Plan your own rehearsal

Choose a job name to edit it. A pin requires inclusion and allows the planner to choose the position. Conflicting pins block the handoff and export. Check the reported cutoff, release a pin or adjust the inputs.

**Import JSON** accepts a scenario like `sample.json` or a full exported report up to 256 KiB. It recalculates the schedule. Refreshing restores the example. Export before closing the tab to keep changes. Reports and printouts include job names.

Use integers for measurements. Supply a window of 60–3,600 seconds, a buffer shorter than the window, a setup time per job and an effective speed in MiB/s. Each of up to 40 jobs needs a unique name, GPU count, minutes since its last checkpoint, checkpoint size in GiB, a deadline in elapsed seconds and a Boolean pin. A deadline of zero uses the start of the buffer.

## Check a decision

The included [report.json](report.json) is an export of the default example. To check a different decision, choose **Export plan** and pass the path of the download to the checker.

```sh
node check.js report.json
```

For the included example, expect 3,960 GPU-minutes saved in 566 seconds. For the final demo state, expect `Verified optimal plan. Saved 1440/4860 GPU-minutes in 559/570 seconds.`

[The checker](check.js) rebuilds every timing, verifies the pins and independently finds the highest value and shortest finish using a list of undominated time and value pairs. It checks consistency with the supplied inputs. Only the operator can confirm those inputs.

[The planner](src/planner.js) assumes all jobs are ready at zero. Writes run serially without interruption. Each takes `setup + ceil(1024 × gib / speed)` seconds and must finish before or at both applicable cutoffs. Each completed save protects `gpus × age` GPU-minutes. The estimate excludes further training, partial writes and restart costs.

The planner sorts jobs by cutoff and tracks the best score at each finish second. Ties favor earlier completion. Tests compare small cases with exhaustive enumeration. Replan if a write falls behind.

## Amplify build record

The [AWS Agent Toolkit Amplify skill](https://github.com/aws/agent-toolkit-for-aws/tree/554ab0a7d67c5f12181c09873c1cf19afa3b270a/plugins/aws-core/skills/aws-amplify) was installed locally at `.agents/skills/aws-amplify/`. Its frontend-only workflow guided initialization of [amplify.jsonc](amplify.jsonc) with the Amplify Gen 3 CLI. The configuration runs `npm ci` and `npm run build` and serves `dist/`. See the [installation and initialization logs](docs/installation.txt) and the [version, selected file hashes and design decisions](docs/build-record.json). Local use requires no AWS credentials.


## License and credits

[Apache License 2.0](LICENSE) · 2026 Last Good Save contributors.

Developed with OpenAI Codex. All example jobs are fictional. No third-party skill files, credentials or user data are needed to run the app.

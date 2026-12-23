# Detected Interval and Workout Type Thresholds Against Real Sessions

**Date:** 2026-12-23
**Status:** Partial. No constant changed; several stay unconfirmed (issue #129).
**Question:** Do the Detected Interval detector (20% contrast, 20 s minimum segment, 15 s smoothing) and the Workout Type rules (Race intensities, Long Run, Tempo) hold on real sessions?

---

## Conclusion

| Threshold | Evidence | Outcome |
| --- | --- | --- |
| Contrast 20% | Best trade-off on 23 prescribed interval sessions and 56 prescribed continuous runs, but many false positives on other runs | Kept. Supported on one athlete, not confirmed in general |
| Smoothing 15 s | 9-15 s perform alike on the prescribed sessions; 21 s and more miss sessions | Kept. Supported on one athlete |
| Minimum segment 20 s | 15-30 s find about the same sessions; 30 s counts repetitions better but drops 100 m repetitions | Kept. Not confirmed; 30 s is the candidate to test next |
| Race 5K / 10K / half (1.00 / 0.97 / 0.92) | 15 titled events, unknown effort, uncertain Thresholds | Kept. Not confirmed |
| Race marathon (0.86) | 10 marathon-distance runs with a Threshold, race or training unknown | Kept. Not confirmed |
| Long Run, duration part (90 min, 1.5 x median) | 9 of 9 prescribed runs of 15 km or more pass; so do 5 of 43 shorter easy runs | Kept. Supported on one athlete |
| Long Run, easy share (70%) | Result depends on the Threshold more than on the constant | Kept. Not confirmed |
| Tempo (15 min in Seiler zone 2) | 4 prescribed tempo runs; result depends on the Threshold | Kept. Not confirmed |

The clearest problem found is not a constant: **continuous runs often get Detected Intervals**, and through them the Intervals type (see "False positives").

## Method

A temporary harness, not committed, ran the project's own `FitActivityParser` (for FIT files), `TelemetryCleaner`, `GradeAdjustedPace`, `IntervalDetector`, `CriticalSpeedFitter`, `WorkoutEvidence` and `WorkoutTypeClassifier`. The sweep used a copy of `IntervalDetector` with its constants made variable, checked to give the same intervals as the real one at the current values. One constant was swept at a time.

- **Labels** came from session titles that state the workout, or from the pace plot, before any detector output was seen. Splitting the titled sessions into "prescribed" (2022, coach-written zones) and "older" was done after the first sweep, so treat that split as exploratory.
- **A session counts as found** when it has at least 3 work intervals, what the Intervals rule needs.
- **Thresholds** were unknown. Threshold pace was the Critical Speed fitted from the previous 90 days, as if the athlete had accepted every Threshold Proposal, and tested at 5% either side. For the Race, Long Run and Tempo checks the last fitted value was carried forward. The Race Prognosis branch of the Race rule was not tested.
- **GPX and CSV inputs** do not go through the FIT parser. GPX has no recorded speed or distance, so the app's own distance synthesis was used, which is noisier than a watch's recorded speed.

## Sources

| Source | Licence | Used for |
| --- | --- | --- |
| [corriporai/presentations](https://github.com/corriporai/presentations) at `53dce79`, the repository author's own runs only | GitHub reports MIT, but the repository has no licence file | 383 titled runs: the labelled set |
| [rikluost/athlete_hr_predict](https://github.com/rikluost/athlete_hr_predict) at `b86413b` | MIT | 58 runs, labelled from the pace plot (3 with surges) |
| [msimms/TestFilesForFitnessApps](https://github.com/msimms/TestFilesForFitnessApps) at `f38b1de` | MIT | 19 recordings; the one labelled interval file has unusable distances, so no evidence |
| [trackeR](https://github.com/trackerproject/trackeR) at `f6ee0c0` | GPL-3 | 32 unlabelled runs |
| [GoldenCheetah OpenData](https://osf.io/6hfpz/) | CC0 1.0 | 9,175 unlabelled runs of 54 athletes |
| The maintainer's own runs | Private, never published | 79 readable runs, no workout steps and almost no Laps |

No recording is committed: most contain a person's routes, and the main source has no licence file.

## Detected Interval sweep

"Prescribed" is the 2022 set: 23 interval sessions (Z4 or harder repetitions) and 56 continuous Z1-Z3 runs. "Older" is the rest of the same athlete's labelled runs, mostly 2018-2021: 30 interval sessions and 130 easy or free runs. "Maintainer" is 79 unlabelled runs. Cells are runs with at least 3 work intervals.

| Contrast / segment / smoothing | Prescribed intervals (of 23) | Prescribed continuous (of 56) | Older intervals (of 30) | Older easy or free (of 130) | Maintainer (of 79) |
| --- | --- | --- | --- | --- | --- |
| **20% / 20 s / 15 s (current)** | **21** | **4** | **23** | **64** | **30** |
| 14% | 22 | 18 | 28 | 114 | 65 |
| 16% | 22 | 9 | 27 | 95 | 56 |
| 18% | 21 | 5 | 26 | 78 | 47 |
| 22% | 19 | 3 | 20 | 44 | 25 |
| 24% | 19 | 2 | 19 | 35 | 16 |
| 26% | 19 | 2 | 17 | 29 | 6 |
| 30% | 18 | 0 | 13 | 21 | 3 |
| segment 10 s | 21 | 6 | 23 | 67 | 31 |
| segment 30 s | 20 | 4 | 22 | 63 | 26 |
| segment 40 s | 19 | 4 | 21 | 60 | 25 |
| smoothing 5 s | 21 | 7 | 28 | 97 | 34 |
| smoothing 9 s | 21 | 5 | 25 | 83 | 34 |
| smoothing 21 s | 18 | 5 | 21 | 51 | 26 |
| smoothing 31 s | 19 | 3 | 21 | 39 | 24 |

- **Contrast.** A higher value removes false positives but loses real sessions, such as alternating Z2 and Z4 kilometres. On the older runs 24% has a slightly better balance; on the prescribed ones 20% has. That is not clear evidence for a change.
- **Minimum segment.** On the prescribed sessions the number of work intervals differs from the stated number of repetitions by 2.5 on average at 20 s and 1.8 at 30 s (exact in 2 and 6 of 23). Two sessions of 20 x 100 m go the other way: 21 and 18 intervals at 20 s, 16 and 13 at 30 s.
- Many older sessions rest standing still. Stops are not Moving Time, so the detector cannot see those recoveries whatever the constants are.

## False positives

- **Maintainer's runs:** by the pace plot, 78 of 79 are continuous and one is ambiguous. Of the 78, 34 have Detected Intervals, 29 have at least 3 work intervals and 19 are typed Intervals. Across all 79, the Intervals rule fires for 15 to 29 as the threshold pace moves 5% either way.
- **athlete_hr_predict:** 22 of 55 runs without surges have at least 3 work intervals. Most of the ones seen are walk breaks on easy runs, whose contrast is far above any usable threshold: 20 of 55 remain at 30%.
- **Brief surges can be missed:** one run with three clear surges of about 40 s in 40 minutes has no Detected Intervals, because the two-class split does not isolate so small a share of the run. Lowering the contrast does not fix it.

- **GoldenCheetah OpenData:** 32% of the runs are typed Intervals. They are unlabelled, so this is only a hint that the type is too common.

These point at how the two levels are chosen (walking against running, rolling pace against repetitions) rather than at the three constants.

## Workout Type

- **Race.** At a race distance, the intensity rule fires for 2 of 3 titled 5K events, 3 of 8 10K and 2 of 4 half marathons, leaving out events titled as run freely or easily. It also fires for 4 of 11, 6 of 23 and 2 of 3 runs at those distances titled as easy, free, tempo, moderate or progressive. A titled event need not have been raced hard. The 10 marathon-distance runs with a Threshold lie between 0.65 and 0.90, and 3 reach 0.86.
- **Long Run and Tempo.** The Critical Speed fitted from this athlete's training (about 2.96 m/s in 2022) appears too low: it puts most of their prescribed easy running in zone 2 or above. At 2.95 m/s, 35 of 43 shorter easy runs pass the Tempo rule's 15 minutes and none of the 9 long runs reaches a 70% easy share. At an assumed 3.3 m/s, 7 of 9 long runs reach it, 3 of 4 tempo runs and 17 of 43 easy runs reach 15 minutes; at 3.4 m/s the counts are 9, 2 and 3. The constants look usable with a realistic Threshold, but those speeds were chosen after the fact, so this confirms nothing.

## What would settle it

- Interval sessions recorded as FIT with workout steps or manual Laps, from several athletes, including 30 s repetitions and walking recoveries.
- Races with known results, from athletes with a tested threshold pace.
- Long and tempo runs from athletes with a tested threshold pace or LTHR.

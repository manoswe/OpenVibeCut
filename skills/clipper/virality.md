# Virality score

Every pick gets a score from 0 to 100. You grade what has to be understood; the app checks your evidence, adds what viewers replayed, and does the sum. Never write or announce a total of your own.

The score ranks the moments of one video against each other. It is not a forecast of views: who posts it, when, and to whom matter as much, and the app cannot see those. Never tell the person a clip "will go viral".

## How

1. Write your draft picks to `draft.txt` in the long video's folder, in the same form as `picks.txt`. (The page shows `picks.txt` as soon as it exists, so keep drafts out of it.)
2. Write `grades.json` beside it:

```json
{
  "01": {
    "hook":     { "grade": 8, "why": "A figure nobody expects, understood cold" },
    "hold":     { "grade": 7, "why": "Asks why in the first line, answers in the last", "quote": "and that is when they cancelled the wedding" },
    "emotion":  { "grade": 8, "why": "Anger at an unfair boss", "quote": "you have to cancel your sister's wedding" },
    "share":    { "grade": 6, "why": "People with a boss like this would send it to a colleague" },
    "surprise": { "grade": 5, "why": "Shocking, though the kind of story is familiar" }
  }
}
```

3. Run `openvibecut clip <work> score --spans @<work>/draft.txt`. It prints each total, what costs it most, and each grade it lowered.
4. Improve the moment, not the grade: a stronger hook line, a start on the claim, an end on the payoff. Change a grade only when the moment changed or you misjudged it. Score again. Two rounds are enough.
5. Leave out what stays weak, even if that means fewer clips than asked, and say so. Then write `picks.txt`. If it differs from the last draft you scored, score once more with `--spans @<work>/picks.txt`.

## Grades

Grade one factor across all picks before going to the next: comparing keeps you honest. Use the whole scale. Most moments of an ordinary talk are 4 to 6.

| Grade | Means |
| --- | --- |
| 0 to 2 | Not there, or works against the clip |
| 3 to 4 | Weak |
| 5 to 6 | Ordinary: fine, would not make anyone stop |
| 7 to 8 | Clearly strong. You can point at the words |
| 9 to 10 | Rare: the best of its kind you would find in hours of talk |

Above 6, every factor except the hook needs a `quote`: words really said inside this moment, copied from the transcript. The app looks for them, and holds the grade at 6 if they are not there.

| Factor | Weight | Ask | Low | High |
| --- | --- | --- | --- | --- |
| `hook` | 25 | Would a stranger with a thumb on the screen stop at the first line heard? | Greeting, setup, needs context | Opens a question, a contradiction or a figure, understood cold |
| `hold` | 20 | Is there a reason to stay until the last second, and does it make sense alone? | Point made early then repeated; ends mid-thought | Tension kept open, each line adds, the payoff is last |
| `emotion` | 15 | Does it stir the viewer up? | Flat, or sad and quiet | Awe, anger, anxiety, laughter, excitement |
| `share` | 15 | Who exactly would someone send this to, and why? | Nobody comes to mind | Useful today, or says what a group of people wish they could say |
| `surprise` | 10 | Does it tell the viewer something they did not expect? | Common advice | Overturns what most people believe |
| `replay` | 15 | Measured by the app: how this stretch ranks in the video's replay curve | | |

The hook is judged on what is heard first: the hook line when one plays first, otherwise the clip's opening words. An opening on "so", "and" or "um" holds it at 4. A hook line that is not said in the moment, or is longer than 8 seconds, holds it at 6.

Without a published replay curve, `replay` is left out and the other five share its weight.

## Where the factors come from

- **Hook and hold.** Platforms rank short video largely on watching. Instagram names watch time, likes and sends as the signals that matter most ([January 2025](https://www.socialmediatoday.com/news/instagram-shares-algorithm-insights-for-2025/738034/)). YouTube staff point to viewing time and engagement for Shorts ([2023](https://buffer.com/resources/youtube-shorts-algorithm/)). A preprint on 46,605 TikTok openings finds that curiosity gaps and urgency do better than direct address or instructions in most categories ([2025](https://sciety.org/articles/activity/10.31235/osf.io/rj2mz_v1), abstract only, not peer reviewed).
- **Feeling, sending, surprise.** In a study of New York Times articles, one standard deviation more of each changed the chance of reaching the most e-mailed list by: anger +34%, awe +30%, practical value +30%, interest +25%, anxiety +21%, surprise +14%, sadness −16% ([Berger and Milkman](https://faculty.wharton.upenn.edu/wp-content/uploads/2011/11/Virality.pdf)). Those were articles, not videos.
- **Replay.** What this video's own viewers went back to: the only direct evidence of interest in the moment itself.

The weights are a judgement made from this evidence. They have not been fitted to, or tested against, the views of posted clips.

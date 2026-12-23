# Home and Account reorganization

Home now presents the personalized weekly summary, the next workout action, the active training block, weight tracking, training volume, upcoming workouts, and recent completed workouts in that order. The next workout is omitted from the upcoming list so it appears only once. In-progress workouts take priority and open the execution route; scheduled workouts use the existing start workflow, including its conflict handling.

The training block and weight tracking components moved intact from Account to Home. Their drawers, editing, export, planned trajectories, and block metrics remain available. The strength-set analytics calculation was extracted into `TrainingVolume` and defaults to weekly grouping; daily grouping and muscle filtering remain available. The dashboard uses the existing account measurement and week-start settings. Its two analytical panels share a row on wider screens and stack on smaller screens.

The active block keeps its primary Edit Block button and a closed-by-default metrics panel. Weight plan details also start closed. Add Weigh-in, Edit Weigh-ins, and Export Weight Data appear directly below the weight plan, with the solid accent border shown in the reference.

Account now contains Profile & Preferences, Appearance, Custom Exercises, Template Tags, and Sign Out. It no longer fetches workout summaries or training blocks. The former `/analytics` route redirects to the Training Volume anchor on Home. No schema or calculation changes were needed.

Assumptions: completed workout summaries remain the source for weekly and lifetime statistics. There is no reliable aggregate weekly prescription target in this page, so the dashboard shows completed values only.

Verification: production build and focused Home, Account, weight tracking, training volume, and workout execution tests passed. Visual review in a live authenticated browser was not available; responsive styling was checked through the existing CSS breakpoints and build.

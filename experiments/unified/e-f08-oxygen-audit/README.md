# F08-055 Freshwater oxygen budget audit

Give the audit the extracted F08-054 evidence directory. It verifies hashes
for the archived 90-day forcing, reference trace and final checkpoint, and
for the paired station CSV. It checks the baseline at every simulated
sample and verifies the exact final state.

    node audit.mjs EXTRACTED_F08_054 OUTPUT_DIRECTORY

The baseline restores 25% of the difference to 9.1 mg/L during each
three-hour step. The sensitivity trials use 5% and 0% over the same
forcing. Each trial adjusts only the atmospheric exchange fraction in a
temporary sibling of the model directory. Files under the model directory
are kept intact. Every internal oxygen ledger is reconciled across both
patches, and the site record is matched at exact simulated timestamps.

The 24-hour budget reports oxygen production, net lateral exchange,
respiratory consumption and air-to-water or water-to-air exchange as
concentration equivalents for each patch. A positive respiration entry
means consumption. The station sensor has no verified depth or spatial
correspondence to the two virtual patches. The reported errors describe
this diagnostic only. No atmospheric coefficient is fitted or adopted.

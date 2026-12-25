# Plate Calculator

![The Plates & bars card with the standard set](/screenshots/exercises/equipment/plates-card.png)

Which plates go on each side of the bar for the weight you want, using the plates you own.

## Set up your plates

Find it in **Equipment**: on the web at the bottom of the Exercises page, in the app under **Library → Equipment → Plates & bars**.

1. Open **Exercises → Equipment → Plates & bars**.
2. Press **Use kg plates** or **Use lb plates**.
3. Set the **Pairs** you own. Set a size to 0 pairs to leave it out.
4. Press **Add plate** for an odd size, such as 1 kg.
5. Edit the **Bars** your gym has, and turn on **Collars count** if you use them.
6. Open a set of a barbell exercise and press the plates button. You see the bar weight, the plates for **each side**, heaviest first, and the total.

If it does not work, the suggestion is short. Then check **Pairs**: the calculator can only use plates you say you own.

## Gyms, dumbbells and machine stacks

If you train in more than one place, keep a **gym** for each one. Every gym has its own plates, bars, dumbbells and machine weight stacks, and one gym is active at a time. The plate calculator and workouts use the active gym.

- **Add gym** copies the active gym's plates and bars into a new gym and makes it active. Give it a name (Home, Work, Hotel) and change what differs.
- Switch the active gym from the gym picker (web) or the gym buttons at the top of **Plates & bars** (mobile).
- **Delete gym** removes the active gym; another one becomes active. With a single gym, **Reset to standard** goes back to the standard set.
- **Dumbbells:** type each size the gym has, separated by spaces, for example `2 4 6 8 10 12.5`.
- **Machine weight stacks (web):** pick the exercise you do on a machine and list the pin settings it really has, odd steps included, for example `5 11.5 18 24.5`. The mobile app keeps them and shows how many are saved.

When progression adds weight (or deloads after a stall), the new weight is rounded to what the active gym has: **up** to the next dumbbell or pin setting for an increase, **down** for a deload. If a preset exercise is linked to a gym machine with its own weight stack, that machine's stack takes precedence; otherwise the active gym profile's machine stack or dumbbell rack is used. Barbell weights are not rounded this way; the plate calculator shows how to load them. With no dumbbells or stacks saved, weights are left as they are.

Gyms need an up-to-date server. With an older server the app shows only the plates and bars, as before.

## Using the calculator

| Step | What it does |
| --- | --- |
| Use kg plates / Use lb plates | Loads a standard set, so you do not type anything |
| Pairs | How many pairs of each plate you have. Set a size to 0 pairs to leave it out |
| Add plate | Adds an odd size, such as a 1 kg plate or a 0.25 kg change plate. Up to three decimals |
| Bars | Edit the name, weight and type of each bar: barbell, women's bar, EZ bar, trap bar or other |
| Collars count | Adds the weight of one collar to the bar |

The standard kg set is 25, 20, 15, 10, 5, 2.5, 1.25 and 0.5 kg with a 20 kg bar. The lb set is 45, 35, 25, 10, 5, 2.5 and 1.25 lb with a 45 lb bar.

On an exercise you [switched to the other unit](/features/exercises/switching-units-in-a-workout) while logging, plates saved in a different unit are not converted: the calculator uses the standard plate set of that unit.

Plates are measured in the unit you pick for the inventory. If the app uses another unit, the calculator converts the target exactly and shows the result in the inventory's unit.

## Use it on a set

For a barbell, EZ bar or trap bar exercise, open the plates action while you log a set:

- **App:** **Plate calculator** in the set menu, **Calculator** on the keyboard bar while the weight is selected, or the plates button beside the weight in the set editor.
- **Web:** open the workout in the player, then the dumbbell button on a set's row.

You see the bar weight, the plates for **each side** from heaviest down, and the total. Pick another bar if the suggested one is wrong.

If your plates cannot make the weight, nothing is rounded for you. The calculator gives the nearest weight you can load below and above the target, and how far each one is from it.

The calculator finds every weight your plates can make, so it still gets it right when you own only one pair of a size or have odd plates. It uses the fewest plates, and the heaviest plates first when there is a choice.

The inventory is private: nobody you share your diary with can read or change it. Someone logging on your behalf sees the standard set for your unit instead of your own plates.

Next step: [Exercise Diary](/features/diary/exercise) to carry on from here.

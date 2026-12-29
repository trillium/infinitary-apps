import type { PanelProps } from "@firstmate/contracts";

const FRUIT = [
  "apricot",
  "banana",
  "cherry",
  "damson",
  "elderberry",
  "feijoa",
  "guava",
  "hawthorn",
  "jackfruit",
  "kumquat",
  "lychee",
  "mulberry",
  "nectarine",
  "orange",
  "papaya",
  "quince",
  "rambutan",
  "satsuma",
  "tangerine",
  "ugli",
  "vanilla",
  "walnut",
  "xigua",
  "yuzu",
  "zucchini",
];

/** Tall prose rows that scroll inside the panel's own frame, so a journey can read its hats before and after a scroll. */
export default function Panel(_props: PanelProps) {
  return (
    <div data-hats-list="" style={{ height: "100%", overflowY: "auto" }}>
      {FRUIT.map((fruit) => (
        <p key={fruit} style={{ margin: 0, height: 64 }}>
          Review the {fruit} notes
        </p>
      ))}
    </div>
  );
}

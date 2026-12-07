/* Two of the owner's reports from 2026-12-04 and 06. */

import React from "react";
import { render, screen, fireEvent } from "@testing-library/react-native";
import { sessionFor } from "../src/studycards";
import { Marked, MarkLinks } from "../src/ui";
import { SCHEMA_VERSION } from "@core/state";
import { REVIEW, DAY } from "@core/scheduler";

/* "This card is blank": a sentence card met before the sentence review dropped
   its sentence («С часов до это вечер.», a caption with its numbers lost) has
   no English left anywhere, and is not dealt. */
describe("a sentence card with nothing on its back", () => {
  const due = () => ({ recognise: { state: REVIEW, s: 3, d: 5, reps: 4, lapses: 0, steps: 0,
                                    lastAt: Date.now() - 5 * DAY, dueAt: Date.now() - DAY } });
  const st = {
    v: SCHEMA_VERSION, seen: { "С часов до это вечер.": due(), "город": due() }, trouble: {}, pinned: [],
    sets: [], drills: {}, unit: {}, flash: ["recognise"], cardKinds: ["words", "sentences"],
    goal: { day: 0, owed: 20, done: 0 },
  };
  it("is never dealt, while a word due beside it is", () => {
    const words = sessionFor(st, {}).items.map((x) => x.word);
    expect(words).not.toContain("С часов до это вечер.");
    expect(words).toContain("город");
  });
});

/* "Highlighted words maybe should also be underlined and clickable": the
   Russian a grammar line sets apart opens its entry. */
describe("Marked Russian is a link", () => {
  it("opens the word it marks", async () => {
    const open = jest.fn();
    await render(
      <MarkLinks.Provider value={{ open, linkable: (w) => w === "час" }}>
        <Marked text="After «оди́н» comes «час»." />
      </MarkLinks.Provider>,
    );
    fireEvent.press(screen.getByLabelText("час, open word"));
    expect(open).toHaveBeenCalledWith("час");
    // A word the dictionary does not have stays plain, not a dead link.
    expect(screen.queryByLabelText("оди́н, open word")).toBeNull();
  });
  it("stays plain with no provider", async () => {
    await render(<Marked text="After «час»." />);
    expect(screen.queryByLabelText("час, open word")).toBeNull();
  });
});

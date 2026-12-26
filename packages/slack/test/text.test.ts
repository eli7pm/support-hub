import { describe, expect, it } from "vitest";
import { validSignature } from "@support-hub/slack";
import { signSlackEvent, slackApp } from "@support-hub/testing";
import { emojiPart, findEmoji, mentionsIn, parsePermalink, parseSlackText, plainText, toSlackText } from "../src/text.ts";

const directory = { people: new Map([["U1", "Sam"]]), groups: new Map([["S1", "on-call"]]), emoji: { shipit: "https://e.example/s.png", ship: "alias:shipit" } };

describe("Slack text", () => {
  it("reads mentions, links, code and emoji", () => {
    expect(parseSlackText("Hi <@U1> &amp; <!subteam^S1>, see <https://a.example?x=1&amp;y=2|docs> `a &lt; b` :shipit: <!here>", directory)).toEqual([
      { type: "text", text: "Hi " }, { type: "mention", text: "@Sam" }, { type: "text", text: " & " }, { type: "mention", text: "@on-call" }, { type: "text", text: ", see " },
      { type: "link", url: "https://a.example?x=1&y=2", text: "docs" }, { type: "text", text: " " }, { type: "code", text: "a < b" }, { type: "text", text: " " },
      { type: "emoji", text: ":shipit:", image: "https://e.example/s.png" }, { type: "text", text: " " }, { type: "mention", text: "@here" },
    ]);
  });
  it("never makes a link out of an unsafe address", () => expect(parseSlackText("<javascript:alert(1)|x>", directory)[0]!.type).toBe("text"));
  it("shows standard, custom, aliased and unknown emoji", () => {
    expect(emojiPart("+1", {}).text).toBe("👍");
    expect(emojiPart("ship", directory.emoji)).toMatchObject({ image: "https://e.example/s.png" });
    expect(emojiPart("not_real_emoji", {}).text).toBe(":not_real_emoji:");
  });
  it("sends picked mentions and escapes typed markup", () => {
    expect(toSlackText("@[Sam](U1) @[on-call](S1) @[here](here) <!channel> a & b")).toBe("<@U1> <!subteam^S1> <!here> &lt;!channel&gt; a &amp; b");
    expect(plainText("Ask @[Sam](U1)")).toBe("Ask @Sam");
  });
  it("finds emoji by name, workspace ones included", () => {
    expect(findEmoji("ship", directory.emoji).slice(0, 2).map((e) => e.name)).toEqual(["ship", "shipit"]);
    expect(findEmoji("thumbsup", {})).toEqual([{ name: "thumbsup", emoji: { type: "emoji", text: "👍" } }]);
    expect(findEmoji("", {})).toHaveLength(8);
    expect(findEmoji("zzzz", {})).toEqual([]);
  });
  it("shows emoji in ticket notes, and lists who is mentioned", () => {
    expect(plainText("Done :tada: at 10:30:45 :shipit:")).toBe("Done 🎉 at 10:30:45 :shipit:");
    expect(mentionsIn("@[Sam](U1) @[on-call](S1)")).toEqual([{ name: "Sam", id: "U1" }, { name: "on-call", id: "S1" }]);
  });
  it("reads message links, including replies", () => {
    expect(parsePermalink("https://acme.slack.com/archives/C1/p1700000000000100")).toEqual({ channelId: "C1", ts: "1700000000.000100" });
    expect(parsePermalink("https://acme.slack.com/archives/C1/p1700000000000200?thread_ts=1700000000.000100&cid=C1")!.ts).toBe("1700000000.000100");
    expect(parsePermalink("https://slack.com.evil.example/archives/C1/p1700000000000100")).toBeUndefined();
    expect(parsePermalink("nope")).toBeUndefined();
  });
  it("checks signatures and age", () => {
    const { body, headers } = signSlackEvent({ type: "message" });
    const [time, signature] = [headers["x-slack-request-timestamp"], headers["x-slack-signature"]];
    expect(validSignature(slackApp.signingSecret, time, body, signature)).toBe(true);
    expect(validSignature("other", time, body, signature)).toBe(false);
    expect(validSignature(slackApp.signingSecret, time, body, signature, Date.now() + 600_000)).toBe(false);
  });
});

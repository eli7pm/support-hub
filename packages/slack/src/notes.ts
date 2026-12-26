export const threadNote = (event: "started in" | "linked from" | "unlinked from", channel: string) => `Slack thread ${event} #${channel}:`;

export const isThreadNote = (text: string) => /^Slack thread (started in|linked from|unlinked from) #\S+:\n/.test(text);

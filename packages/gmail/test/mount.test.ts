import { expect, it } from "vitest";
import { propertyRules } from "../web/mount.ts";

it("picks out only the @property rules", () => {
  expect(propertyRules('.a{color:red}@property --tw-x{syntax:"*";inherits:false}.b{margin:0}@property --y{syntax:"<length>";inherits:false;initial-value:0}'))
    .toBe('@property --tw-x{syntax:"*";inherits:false}\n@property --y{syntax:"<length>";inherits:false;initial-value:0}');
});

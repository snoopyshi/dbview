import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { rowsToCsv, rowsToTsv } from "../src/export/resultExport.ts";

describe("rowsToCsv", () => {
  it("writes a header and escaped fields", () => {
    assert.equal(
      rowsToCsv(["id", "name"], [
        ["1", "alice"],
        ["2", 'say "hi"'],
      ]),
      'id,name\n1,alice\n2,"say ""hi"""\n',
    );
  });

  it("quotes fields with commas or newlines", () => {
    assert.equal(rowsToCsv(["a"], [["x,y"]]), 'a\n"x,y"\n');
    assert.equal(rowsToCsv(["a"], [["x\ny"]]), 'a\n"x\ny"\n');
  });
});

describe("rowsToTsv", () => {
  it("joins with tabs and newlines without CSV quoting", () => {
    assert.equal(
      rowsToTsv(["id", "name"], [
        ["1", "alice"],
        ["2", "bob"],
      ]),
      "id\tname\n1\talice\n2\tbob\n",
    );
  });
});

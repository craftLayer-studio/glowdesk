import { describe, expect, it } from "vitest";
import { badRows, guessColumns, isDayOff, mergeRows, nameOnlyKey, parseTable, parseVcf, readAmount, readBirthday, readDate, readPhone, readRows, READY_MENU, toCsv } from ".";

const TODAY = "2027-01-10";
const read = (text: string) => {
  const grid = parseTable(text);
  const { hasHeader, columns } = guessColumns(grid);
  return readRows(grid, hasHeader, columns, TODAY);
};

describe("tables", () => {
  it("reads commas, semicolons, pasted cells and quotes with line breaks", () => {
    expect(parseTable("\uFEFFName,Notes\r\n\"Jain, Neha\",\"likes \"\"short\"\"\nand quick\"\r\n\r\n")).toEqual([["Name", "Notes"], ["Jain, Neha", 'likes "short"\nand quick']]);
    expect(parseTable("Name;Due\nNeha;1,500")).toEqual([["Name", "Due"], ["Neha", "1,500"]]);
    expect(parseTable("Neha, Mrs\t98765 43210")).toEqual([["Neha, Mrs", "98765 43210"]]);
  });

  it("reads lines from a chat", () => {
    expect(parseTable("Neha Sharma 98765 43210\nRavi - +91 9123456789")).toEqual([["Neha Sharma", "98765 43210"], ["Ravi", "+91 9123456789"]]);
  });

  it("reads its own CSV files back without the added quote mark", () => {
    expect(parseTable(toCsv([["Name", "Phone"], ["Neha", "+91 98765 43210"]]))).toEqual([["Name", "Phone"], ["Neha", "+91 98765 43210"]]);
  });
});

describe("contact files", () => {
  it("reads names, several numbers, birthdays and old Hindi files", () => {
    const vcf = [
      "BEGIN:VCARD", "VERSION:3.0", "FN:Neha Sharma", "item1.TEL;TYPE=CELL:+91 98765-43210", "TEL:09123456789", "BDAY:1990-01-05", "END:VCARD",
      "BEGIN:VCARD", "VERSION:2.1", "N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:;=E0=A4=B0=E0=A4=\r\n=B5=E0=A4=BF;;;", "TEL;CELL:9876500000", "BDAY:--0105", "END:VCARD",
    ].join("\r\n");
    expect(parseVcf(vcf)).toEqual([["Name", "Phone", "Birthday"], ["Neha Sharma", "+91 98765-43210 / 09123456789", "1990-01-05"], ["रवि", "9876500000", "05/01"]]);
  });
});

describe("cells as people type them", () => {
  it("reads one phone written in three ways, and keeps a second number", () => {
    const same = ["+91 98765 43210", "09876543210", "9876543210"].map((c) => readPhone(c));
    expect(new Set(same.map((p) => "phone" in p && p.phone))).toEqual(new Set(["+919876543210"]));
    expect(readPhone("98765 43210 / 022-25544331 / 91234 56789")).toEqual({ phone: "+919876543210", others: ["+919123456789"] });
    expect(readPhone("9.87654E+09")).toMatchObject({ problem: expect.stringContaining("Excel shortened") });
    expect(readPhone("12345")).toHaveProperty("problem");
  });

  it("reads dates with the day first and refuses days that do not exist", () => {
    expect(["5/1/2027", "05-01-27", "5.1.2027", "5 Jan 2027", "05-Jan-27", "2027-01-05"].map(readDate)).toEqual(Array(6).fill("2027-01-05"));
    expect(["31/2/2027", "5/13/2027", "soon", "5/1"].map(readDate)).toEqual([null, null, null, null]);
    expect(["5/1", "5 Jan", "5/1/1990", "29/2", "x"].map(readBirthday)).toEqual(["01-05", "01-05", "01-05", "02-29", null]);
  });

  it("reads amounts with commas and the rupee sign", () => {
    expect(["₹1,500", "Rs. 1,500/-", "1500.50", "0", "abc", "-5"].map(readAmount)).toEqual([150_000, 150_000, 150_050, 0, null, null]);
  });
});

describe("columns", () => {
  it("knows header names of Excel lists, Google contacts and Hindi registers", () => {
    expect(guessColumns([["Client Name", "Mobile No.", "Last Visit", "Udhaar"]])).toEqual({ hasHeader: true, columns: { name: 0, phone: 1, lastVisit: 2, due: 3 } });
    expect(guessColumns([["First Name", "Last Name", "Phone 1 - Value"]]).columns).toEqual({ name: 0, lastName: 1, phone: 2 });
    expect(guessColumns([["नाम", "मोबाइल", "उधार"]]).columns).toEqual({ name: 0, phone: 1, due: 2 });
  });

  it("finds name and phone without a header", () => {
    expect(guessColumns([["98765 43210", "Neha"], ["9123456789", "Ravi"]])).toEqual({ hasHeader: false, columns: { phone: 0, name: 1 } });
  });
});

describe("rows", () => {
  it("says for each bad row what is wrong, with the line of the sheet", () => {
    const rows = read("Name,Phone,Last visit,Due\nNeha,9876543210,5/1/2027,\"₹1,500\"\nRavi,12345,,\n,,,x\nAsha,9123456789,5/2/2027,\nMohan,,,500\nSita,,,");
    expect(rows.map((r) => [r.line, r.problem])).toEqual([
      [2, null],
      [3, "This phone number is not right. It needs 10 digits and starts with 6, 7, 8 or 9"],
      [4, "No name and no phone number"],
      [5, "The last visit is in the future"],
      [6, "Dues need a phone number"],
      [7, null],
    ]);
    expect(rows[0]).toMatchObject({ name: "Neha", phone: "+919876543210", lastVisitOn: "2027-01-05", duePaise: 150_000 });
  });

  it("names a client without a name after the phone, and joins first and last name", () => {
    expect(read("First Name,Last Name,Phone\n,,9876543210\nNeha,Jain,9123456789").map((r) => r.name)).toEqual(["Client 3210", "Neha Jain"]);
  });

  it("needs all three parts of a package", () => {
    const rows = read("Name,Phone,Package,Sessions left,Package expiry\nNeha,9876543210,Facials,4,5/6/2027\nRavi,9123456789,Facials,4,\nAsha,9123456780,Facials,4,5/1/2027");
    expect(rows[0].pack).toEqual({ name: "Facials", sessionsLeft: 4, expiresOn: "2027-06-05" });
    expect(rows.slice(1).map((r) => r.problem)).toEqual(["A package needs its name, the sessions left and the last day, all three", "This package is no longer valid"]);
  });

  it("fills blanks from a second row but keeps the first name", () => {
    const [a, b] = read("Name,Phone,Last visit,Birthday\nNeha,9876543210,1/1/2027,\nNeha J,9876543210,5/1/2027,5/1");
    expect(mergeRows(a, b)).toMatchObject({ name: "Neha", lastVisitOn: "2027-01-05", birthdayMd: "01-05" });
    expect(nameOnlyKey(a)).not.toBe(nameOnlyKey(b));
  });
});

describe("rows that were not saved", () => {
  it("come back as typed, with the reason, and can be imported again after a correction", () => {
    const grid = parseTable("Name,Phone,Notes\nNeha,+91 98765 43210,=cmd\nRavi,12345");
    const [, ravi] = readRows(grid, true, guessColumns(grid).columns, TODAY);
    const rows = badRows(grid, true, [ravi]);
    expect(rows).toEqual([["Name", "Phone", "Notes", "Problem"], ["Ravi", "12345", "", ravi.problem]]);

    const file = toCsv(rows).replace("12345", "9876500000");
    expect(read(file)).toMatchObject([{ name: "Ravi", phone: "+919876500000", notes: "", problem: null }]);
    // Text that looks like a formula is marked in the file and read back clean.
    expect(toCsv(badRows(grid, true, [{ line: 2, problem: "x" }]))).toContain("'=cmd");
    expect(read(toCsv(badRows(grid, true, [{ line: 2, problem: "x" }])))[0]).toMatchObject({ phone: "+919876543210", notes: "=cmd" });
  });
});

describe("shop setup", () => {
  it("gives a ready menu per shop type; only the massage of a spa has no price", () => {
    expect(READY_MENU.barbershop).toHaveLength(8);
    expect(READY_MENU.ladies.some((m) => m.gender === "men")).toBe(false);
    expect(Object.values(READY_MENU).flat().filter((m) => m.rupees === null).map((m) => m.name)).toEqual(["Body massage"]);
  });

  it("knows the weekly day off by the calendar date", () => {
    expect([isDayOff("2027-01-05", 2), isDayOff("2027-01-06", 2), isDayOff("2027-01-05", null)]).toEqual([true, false, false]);
  });
});

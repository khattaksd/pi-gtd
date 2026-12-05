/** pi-gtd — mottos tests */

import { describe, expect, it } from "vitest";
import { MOTTOS, dayOfYear, pickMotto } from "./mottos";

describe("dayOfYear", () => {
	it("is 1-based and handles leap years", () => {
		expect(dayOfYear(new Date(2027, 0, 1))).toBe(1);
		expect(dayOfYear(new Date(2027, 11, 31))).toBe(365);
		expect(dayOfYear(new Date(2028, 11, 31))).toBe(366); // 2028 is a leap year
	});
});

describe("pickMotto", () => {
	it("is stable across the whole day", () => {
		expect(pickMotto(new Date(2026, 5, 14, 0, 1))).toBe(pickMotto(new Date(2026, 5, 14, 23, 59)));
	});

	it("advances one motto per day", () => {
		expect(pickMotto(new Date(2026, 0, 1))).not.toBe(pickMotto(new Date(2026, 0, 2)));
	});

	it("cycles through the entire list", () => {
		const seen = new Set(MOTTOS.map((_, i) => pickMotto(new Date(2026, 0, i + 1))));
		expect(seen.size).toBe(MOTTOS.length);
	});
});

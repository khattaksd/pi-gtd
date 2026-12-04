/** pi-gtd — types */

export type GtdState = "current" | "idea" | "done";

export interface GtdNote {
	type: "qa" | "note";
	/** for qa notes */
	q?: string;
	a?: string;
	/** for plain notes */
	text?: string;
	/** ISO timestamp */
	at: string;
}

export interface GtdTask {
	/** 4-char hex id, unique within its store */
	id: string;
	text: string;
	state: GtdState;
	/** cwd where the task was captured (null = global / project-less) */
	project: string | null;
	createdAt: string;
	doneAt: string | null;
	/** id of the task that was current when this idea was captured */
	capturedDuring: string | null;
	notes: GtdNote[];
}

export interface GtdStore {
	version: 1;
	/** exactly one current task per store (or null) */
	currentId: string | null;
	tasks: GtdTask[];
}

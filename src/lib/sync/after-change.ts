/** Push to Drive soon after every change, so Drive is always a full backup. */

/** Wait this long after the last change before syncing (ms). */
export const SYNC_AFTER_CHANGE_MS = 8000;

export interface AfterChangeDeps {
	/** Calls `fn` after every database write; returns unsubscribe. */
	onWrite: (fn: () => void) => () => void;
	engine: { busy: boolean; hasLocalChanges(): Promise<boolean>; sync(): Promise<unknown> };
	/** False when sync can't run now (not connected): changes wait locally for the next sync. */
	canSync: () => boolean;
	delayMs?: number;
}

/** Starts watching; returns a stop function. */
export function syncAfterChanges(deps: AfterChangeDeps): () => void {
	const delay = deps.delayMs ?? SYNC_AFTER_CHANGE_MS;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const fire = async () => {
		timer = undefined;
		if (!deps.canSync()) return;
		if (deps.engine.busy) {
			// A running sync may have started before this change: check again after it.
			schedule();
			return;
		}
		// The sync's own writes (merged rows, its timestamps) leave nothing to upload: skip them.
		if (await deps.engine.hasLocalChanges()) await deps.engine.sync();
	};
	const schedule = () => {
		clearTimeout(timer);
		timer = setTimeout(() => void fire(), delay);
	};
	const off = deps.onWrite(() => {
		if (deps.canSync()) schedule();
	});
	return () => {
		off();
		clearTimeout(timer);
	};
}

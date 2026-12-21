import type { Db } from './db';

/**
 * A copy of a database file that is safe to leave the device (Drive, backups): without the
 * device's own values in `local_meta`, such as the AI key. VACUUM also removes the bytes that
 * deleted rows leave behind in the file.
 */
export async function withoutLocalMeta(
	bytes: Uint8Array,
	openFromBytes: (bytes: Uint8Array) => Promise<Db>
): Promise<Uint8Array> {
	const copy = await openFromBytes(bytes);
	try {
		await copy.run("DELETE FROM local_meta WHERE key <> 'schema_version'");
		await copy.exec('VACUUM');
		return await copy.exportBytes();
	} finally {
		await copy.close();
	}
}

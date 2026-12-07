import {
    getOriginPrivateDirectory,
    polyfillDataTransferItem,
    showDirectoryPicker,
    showOpenFilePicker,
    showSaveFilePicker,
    support,
} from 'file-system-access';
import cache from 'file-system-access/lib/adapters/cache.js';
import indexeddb from 'file-system-access/lib/adapters/indexeddb.js';
import memory from 'file-system-access/lib/adapters/memory.js';
import type { FileSystemAccessLib } from './FileSystemAccessLib';

async function openFileSystemIdb(): Promise<IDBDatabase> {
    return new Promise<IDBDatabase>((resolve, reject) => {
        const req = globalThis.indexedDB.open('fileSystem');
        req.onupgradeneeded = () => {
            const upgradeDb = req.result;
            const store = upgradeDb.objectStoreNames.contains('entries')
                ? req.transaction!.objectStore('entries')
                : upgradeDb.createObjectStore('entries', { autoIncrement: true });
            // Atomically create the root directory entry (key = 1) inside onupgradeneeded.
            // Upstream file-system-access schedules add({}) in transaction.oncomplete, which
            // races with request.onsuccess and causes NotFoundError on first visit.
            store.put({}, 1);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB fileSystem'));
        req.onblocked = () => reject(new Error('IndexedDB fileSystem open blocked by another tab'));
    });
}

async function ensureIndexedDbRootReady(): Promise<void> {
    if (typeof globalThis.indexedDB === 'undefined') {
        throw new Error('IndexedDB is not available in this browser context.');
    }
    let db = await openFileSystemIdb();
    if (!db.objectStoreNames.contains('entries')) {
        db.close();
        await new Promise<void>((resolve, reject) => {
            const delReq = globalThis.indexedDB.deleteDatabase('fileSystem');
            delReq.onsuccess = () => resolve();
            delReq.onerror = () => reject(delReq.error ?? new Error('Failed to reset corrupted IndexedDB fileSystem'));
            delReq.onblocked = () => resolve();
        });
        db = await openFileSystemIdb();
    }
    try {
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction('entries', 'readwrite');
            const store = tx.objectStore('entries');
            const getReq = store.get(1);
            getReq.onsuccess = () => {
                if (!getReq.result || typeof getReq.result !== 'object') {
                    store.put({}, 1);
                }
            };
            getReq.onerror = () => reject(getReq.error ?? new Error('Failed to verify IndexedDB root entry'));
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error ?? new Error('IndexedDB root verification failed'));
            tx.onabort = () => reject(tx.error ?? new Error('IndexedDB root verification aborted'));
        });
    }
    finally {
        db.close();
    }
}

async function safeIndexedDbAdapter(options?: any): Promise<any> {
    await ensureIndexedDbRootReady();
    return indexeddb(options);
}

const hasIndexedDb = typeof globalThis !== 'undefined' && typeof globalThis.indexedDB !== 'undefined';

export const browserFileSystemAccess: FileSystemAccessLib = {
    support: {
        ...support,
        adapter: {
            ...support.adapter,
            indexeddb: hasIndexedDb,
            memory: true,
        },
    },
    adapters: {
        indexeddb: safeIndexedDbAdapter,
        cache,
        memory,
    },
    getOriginPrivateDirectory,
    async polyfillDataTransferItem() {
        await polyfillDataTransferItem();
    },
    showDirectoryPicker,
    showOpenFilePicker,
    showSaveFilePicker,
};

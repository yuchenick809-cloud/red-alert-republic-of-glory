import type { VirtualFile } from "./VirtualFile";
export class MemArchive {
    private entries: Map<string, VirtualFile>;
    constructor() {
        this.entries = new Map<string, VirtualFile>();
    }
    addFile(file: VirtualFile): void {
        this.entries.set(file.filename.toLowerCase(), file);
    }
    containsFile(filename: string): boolean {
        return this.entries.has(filename.toLowerCase());
    }
    openFile(filename: string): VirtualFile {
        const key = filename.toLowerCase();
        if (!this.entries.has(key)) {
            throw new Error(`File "${filename}" not found in MemArchive`);
        }
        const file = this.entries.get(key)!;
        file.stream.seek(0);
        return file;
    }
    listFiles(): string[] {
        return [...this.entries.keys()];
    }
    getAllFiles(): VirtualFile[] {
        return [...this.entries.values()];
    }
}

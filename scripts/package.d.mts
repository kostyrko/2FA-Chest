type File = [path: string, content: Buffer];
export function zip(files: File[]): Buffer;
export function filesIn(folder: string): Promise<File[]>;
export function forStore(files: File[]): File[];

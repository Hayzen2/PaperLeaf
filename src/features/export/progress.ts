export type Progress = (done: number, total: number, detail?: string) => void

export const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

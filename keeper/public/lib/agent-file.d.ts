// The shapes of agent-file.js, for the tests here and for the website, which takes both files.
export type Tool = { id: string; name: string; was?: string; all: string; one: string | null }
export type PartGene = 'self' | 'nature' | 'voice' | 'beliefs' | 'skills'
export type AgentPart = { gene: PartGene | 'remember'; head: string; lines: string[]; left: number }
type Words = { text: string; strength?: number }
export type MindItem = { kind: 'belief' | 'skill'; text: string; strength: number }
export type AgentGenes = { self?: string; nature?: Record<string, number>; voice?: string[]; beliefs?: Words[]; skills?: Words[] }
export type AgentSays = { name: string; about: string; from: string }
/** `page`: with the short page and its memory, the text of the page, which is all a tool reads at its start */
export type SavedFile = { name: string; files: { name: string; text: string }[]; page?: string }
export const TOOLS: Tool[]
export const PARTS: [PartGene, string][]
export const MOST: number
export const MOST_ABOUT: number
export function slugOf(name: string): string
export function natureLine(n: Record<string, number>): string
export function partsOf(genes: AgentGenes, off?: string[]): AgentPart[]
export function aboutOf(name: string, genes: AgentGenes): string
export function frameOf(tool: string, o: AgentSays): { before: string[]; after: string[]; beside?: { name: string; lines: string[] }[] }
export function lineFor(tool: string, l: string): string
export type AgentAsked = AgentSays & { genes: AgentGenes; off?: string[]; /** 'recall': the short page and a memory to look things up in */ shape?: 'one' | 'recall'; /** for one project */ one?: boolean }
export function agentFile(tool: string, o: AgentAsked): SavedFile
export const RECALLED: number
export const RECALL: string
export function sha256(text: string): string
export function mindOf(genes: AgentGenes, off?: string[]): MindItem[]
export function homeOf(slug: string, one?: boolean): string
export function rememberLines(mind: MindItem[], home: string): string[]
export function pageParts(genes: AgentGenes, off?: string[], home?: string): AgentPart[]
export function mindFiles(o: AgentAsked): { name: string; text: string }[]
export function placeOf(t: Tool, slug: string, one?: boolean): string
export function textOf(f: SavedFile): string
export function zipOf(files: { name: string; text: string }[]): Uint8Array

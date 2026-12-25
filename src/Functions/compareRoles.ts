export interface RolePosition {
 id: string;
 position: number;
}

export default (a: RolePosition, b: RolePosition): number =>
 a.position - b.position || b.id.length - a.id.length || Number(b.id > a.id) - Number(b.id < a.id);

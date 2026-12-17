/** "Ada, Bo and Cy": names as a sentence. */
export function joinNames(names: string[]): string {
  if (names.length <= 2) return names.join(" and ");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** The notice posted in a group when an admin takes people out of it. */
export function memberRemovedText(adminName: string | undefined, removedNames: string[]): string {
  return `${adminName || "An admin"} removed ${joinNames(removedNames.length ? removedNames : ["a member"])}`;
}

/** The notice posted when someone leaves a group by themselves. */
export function memberLeftText(name: string | undefined): string {
  return `${name || "Someone"} left`;
}

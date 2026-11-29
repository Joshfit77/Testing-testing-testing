import "server-only";

/**
 * The eleven approved teachers (founder's list, 2026-11-28). No material of theirs (sermons, books, articles,
 * transcripts, photographs, biographies) is imported, stored or shown (founder decision, 2026-11-29): the shared
 * biblical understanding they represent is expressed in the app's own theological framework
 * (src/lib/biblical-ai/framework.ts). This server-only list exists only as a guardrail: the answer checks
 * (src/lib/biblical-ai/answer.ts) remove any sentence that names one of them or attributes a view to them, and add a
 * fixed note when a member asks about one. Never shown to members; never sent to the AI.
 */
export const APPROVED_TEACHERS: { slug: string; name: string; ministry: string | null }[] = [
  { slug: "john-macarthur", name: "John MacArthur", ministry: "Grace to You" },
  { slug: "ray-comfort", name: "Ray Comfort", ministry: "Living Waters" },
  { slug: "john-piper", name: "John Piper", ministry: "Desiring God" },
  { slug: "paul-washer", name: "Paul Washer", ministry: "HeartCry Missionary Society" },
  { slug: "tim-conway", name: "Tim Conway", ministry: "I'll Be Honest" },
  { slug: "voddie-baucham", name: "Voddie Baucham", ministry: null },
  { slug: "billy-graham", name: "Billy Graham", ministry: "Billy Graham Evangelistic Association" },
  { slug: "alistair-begg", name: "Alistair Begg", ministry: "Truth For Life" },
  { slug: "mark-spence", name: "Mark Spence", ministry: "Living Waters" },
  { slug: "frank-turk", name: "Frank Turk", ministry: null },
  { slug: "jeff-durbin", name: "Jeff Durbin", ministry: "Apologia Studios / Apologia Church" },
];

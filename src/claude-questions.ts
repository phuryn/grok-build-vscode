import type { QuestionItem } from "./acp";

type FormAnswers = Record<string, string | string[]>;

/** In the Claude adapter only AskUserQuestion ties a form to a tool call and
 * supplies the indexed fields with a marked custom-answer companion. */
export function claudeElicitationQuestions(params: any): QuestionItem[] {
  const properties = params?.requestedSchema?.properties;
  if (params?.mode !== "form" || typeof params.toolCallId !== "string" || !params.toolCallId
      || params.requestedSchema?.type !== "object" || !properties || typeof properties !== "object") return [];
  const fieldCount = Object.keys(properties).length;
  if (!fieldCount || fieldCount % 2 !== 0) return [];
  const questions: QuestionItem[] = [];
  for (let index = 0; index < fieldCount / 2; index++) {
    const key = `question_${index}`;
    const schema = properties[key];
    const custom = properties[`${key}_custom`];
    const marker = custom?._meta?._askUserQuestionCustomAnswer;
    const multiSelect = schema?.type === "array";
    const choices = multiSelect ? schema.items?.anyOf : schema?.oneOf;
    const question = fieldCount === 2 ? schema?.description ?? params.message : schema?.description;
    if ((!multiSelect && schema?.type !== "string") || custom?.type !== "string"
        || marker?.questionId !== key || marker?.isCustomAnswer !== true
        || typeof question !== "string" || !question.trim() || !Array.isArray(choices) || !choices.length
        || choices.some(choice => typeof choice?.const !== "string" || !choice.const.trim())) return [];
    questions.push({
      key, question, multiSelect,
      header: typeof schema.title === "string" ? schema.title : undefined,
      options: choices.map(choice => ({
        label: choice.const,
        description: typeof choice.description === "string" ? choice.description : undefined,
      })),
    });
  }
  return questions;
}

export function claudeElicitationContent(
  questions: readonly QuestionItem[], answers: Record<string, string>, form?: FormAnswers,
): FormAnswers {
  const content: FormAnswers = {};
  for (const { key, question, options, multiSelect } of questions) {
    const field = key!;
    const customField = `${field}_custom`;
    const custom = form?.[customField];
    const oldAnswer = answers[question];
    // Older pages send the shared card's display answer only. Preserve its
    // full text as custom input when it can't be decoded as a selection.
    const known = (value: string) => options.some(option => option.label === value);
    const picked = form?.[field] ?? (!form && typeof oldAnswer === "string"
      ? multiSelect ? (known(oldAnswer) ? [oldAnswer] : oldAnswer.split(", ")) : oldAnswer
      : undefined);
    if (typeof custom === "string" && custom.trim()) content[customField] = custom.trim();
    else if (multiSelect && Array.isArray(picked) && picked.length && picked.every(known)) content[field] = picked;
    else if (!multiSelect && typeof picked === "string" && known(picked)) content[field] = picked;
    else if (!form && typeof oldAnswer === "string" && oldAnswer.trim()) content[customField] = oldAnswer.trim();
  }
  return content;
}

import { z } from "zod";
import { ModelError, type Transport } from "./types";

/** The part of Cloudflare's `AI` binding that is used here. */
export interface AiBinding {
  run(model: string, input: object): Promise<unknown>;
}

const Answer = z.object({
  choices: z.tuple([z.object({ message: z.object({ content: z.string() }) })], z.unknown()),
  usage: z.object({ prompt_tokens: z.number(), completion_tokens: z.number() }),
});

/**
 * An open model that runs next to the website, for bills that nobody recorded an answer for. It needs
 * no login. It is weaker than the readers, which is safe here: it only proposes, and code decides.
 */
export const workersAi = (ai: AiBinding, model = "@cf/openai/gpt-oss-120b"): Transport => ({
  vendor: "openai",
  model,
  async send({ system, prompt, effort }, jsonSchema, signal) {
    const late = new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(new ModelError(`${model} ran out of time`, "openai", true)));
    });
    const input = {
      messages: [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
      response_format: { type: "json_schema", json_schema: jsonSchema },
      reasoning_effort: effort,
      max_tokens: 6000,
    };
    const answer = Answer.safeParse(await Promise.race([ai.run(model, input), late]));
    if (!answer.success) throw new ModelError(`${model} gave no text`, "openai", true, { cause: answer.error });
    const { choices, usage } = answer.data;
    try {
      const json: unknown = JSON.parse(choices[0].message.content);
      return { json, model, inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens };
    } catch (error) {
      throw new ModelError(`${model} did not return JSON`, "openai", true, { cause: error });
    }
  },
});

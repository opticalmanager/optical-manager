import {
  FunctionCallingMode,
  GoogleGenerativeAI,
  SchemaType,
  type Content,
  type FunctionDeclaration,
  type FunctionDeclarationSchema,
  type FunctionDeclarationSchemaProperty,
  type Part,
} from "@google/generative-ai";
import { z } from "zod";
import type { EvaTokenUsage } from "@/db/schema";
import { getOrganizationAiConfig } from "@/services/organization.service";
import { resolveGeminiModel, sanitizeGeminiApiKey } from "@/utils/ai.utils";

export interface EvaLlmToolSchemaDef {
  name: string;
  description: string;
  inputSchema: z.ZodTypeAny;
}

export interface EvaInlineAttachment {
  mimeType: string;
  base64Data: string;
  fileName: string;
}

export interface EvaLlmMessage {
  role: "user" | "assistant" | "tool";
  content?: string;
  inlineAttachments?: EvaInlineAttachment[];
  toolCalls?: EvaLlmToolCall[];
  rawModelParts?: Part[];
  toolResponse?: { name: string; response: unknown };
}

export interface EvaLlmToolCall {
  name: string;
  args: Record<string, unknown>;
  thoughtSignature?: string;
}

export interface EvaLlmTurnParams {
  organizationId: string;
  systemInstruction: string;
  messages: EvaLlmMessage[];
  tools: EvaLlmToolSchemaDef[];
  modelTier?: "fast" | "main";
  onTextDelta?: (delta: string) => void;
}

export interface EvaLlmTurnResponse {
  text: string;
  toolCalls: EvaLlmToolCall[];
  rawModelParts?: Part[];
  tokenUsage?: EvaTokenUsage;
  model: string;
}

export interface EvaLlmProvider {
  generateTurn(params: EvaLlmTurnParams): Promise<EvaLlmTurnResponse>;
}

function unwrapZodType(schema: z.ZodTypeAny): z.ZodTypeAny {
  let current: z.ZodTypeAny = schema;
  while (
    current instanceof z.ZodOptional ||
    current instanceof z.ZodNullable ||
    current instanceof z.ZodDefault ||
    current instanceof z.ZodEffects
  ) {
    if (current instanceof z.ZodEffects) {
      current = current.innerType();
    } else if (current instanceof z.ZodDefault) {
      current = current.removeDefault();
    } else {
      current = current.unwrap();
    }
  }
  return current;
}

function zodPropertyToGeminiSchema(
  schema: z.ZodTypeAny
): FunctionDeclarationSchemaProperty {
  const inner = unwrapZodType(schema);

  if (inner instanceof z.ZodString) {
    return { type: SchemaType.STRING };
  }
  if (inner instanceof z.ZodNumber) {
    return { type: SchemaType.NUMBER };
  }
  if (inner instanceof z.ZodBoolean) {
    return { type: SchemaType.BOOLEAN };
  }
  if (inner instanceof z.ZodEnum) {
    return {
      type: SchemaType.STRING,
      format: "enum",
      enum: [...inner.options] as string[],
    };
  }
  if (inner instanceof z.ZodArray) {
    return {
      type: SchemaType.ARRAY,
      items: zodPropertyToGeminiSchema(inner.element),
    };
  }
  if (inner instanceof z.ZodObject) {
    return zodObjectToGeminiParameters(inner);
  }
  return { type: SchemaType.STRING };
}

function zodObjectToGeminiParameters(
  schema: z.ZodTypeAny
): FunctionDeclarationSchema & { type: typeof SchemaType.OBJECT } {
  const unwrapped = unwrapZodType(schema);
  if (!(unwrapped instanceof z.ZodObject)) {
    return {
      type: SchemaType.OBJECT,
      properties: {},
    };
  }

  const shape = unwrapped.shape as Record<string, z.ZodTypeAny>;
  const properties: Record<string, FunctionDeclarationSchemaProperty> = {};
  const required: string[] = [];

  for (const [key, fieldSchema] of Object.entries(shape)) {
    properties[key] = zodPropertyToGeminiSchema(fieldSchema);
    const isOptional =
      fieldSchema instanceof z.ZodOptional ||
      fieldSchema instanceof z.ZodDefault ||
      fieldSchema instanceof z.ZodNullable;
    if (!isOptional) {
      required.push(key);
    }
  }

  return {
    type: SchemaType.OBJECT,
    properties,
    ...(required.length > 0 ? { required } : {}),
  };
}

function toGeminiFunctionDeclarations(
  tools: EvaLlmToolSchemaDef[]
): FunctionDeclaration[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: zodObjectToGeminiParameters(tool.inputSchema),
  }));
}

function toGeminiContents(messages: EvaLlmMessage[]): Content[] {
  const contents: Content[] = [];
  for (const msg of messages) {
    if (msg.role === "user") {
      const parts: Part[] = [];
      if (msg.inlineAttachments && msg.inlineAttachments.length > 0) {
        for (const att of msg.inlineAttachments) {
          parts.push({
            inlineData: {
              mimeType: att.mimeType,
              data: att.base64Data,
            },
          });
        }
      }
      parts.push({ text: msg.content || "" });
      contents.push({
        role: "user",
        parts,
      });
    } else if (msg.role === "assistant") {
      if (msg.rawModelParts && msg.rawModelParts.length > 0) {
        contents.push({ role: "model", parts: msg.rawModelParts });
        continue;
      }
      const parts: Part[] = [];
      if (msg.content) {
        parts.push({ text: msg.content });
      }
      if (msg.toolCalls && msg.toolCalls.length > 0) {
        for (const call of msg.toolCalls) {
          parts.push({
            functionCall: {
              name: call.name,
              args: call.args,
            },
            ...(call.thoughtSignature
              ? { thoughtSignature: call.thoughtSignature }
              : {}),
          } as Part);
        }
      }
      if (parts.length > 0) {
        contents.push({ role: "model", parts });
      }
    } else if (msg.role === "tool" && msg.toolResponse) {
      const fnPart: Part = {
        functionResponse: {
          name: msg.toolResponse.name,
          response: { result: msg.toolResponse.response },
        },
      };
      const prev = contents[contents.length - 1];
      if (
        prev &&
        prev.role === "user" &&
        prev.parts.every((p) => "functionResponse" in p)
      ) {
        prev.parts.push(fnPart);
      } else {
        contents.push({
          role: "user",
          parts: [fnPart],
        });
      }
    }
  }
  return contents;
}

export class GeminiEvaProvider implements EvaLlmProvider {
  async generateTurn(params: EvaLlmTurnParams): Promise<EvaLlmTurnResponse> {
    const orgAiConfig = await getOrganizationAiConfig(params.organizationId);
    const apiKey =
      sanitizeGeminiApiKey(process.env.EVA_LLM_API_KEY) || orgAiConfig.apiKey;

    if (!apiKey) {
      throw new Error("EVA_LLM_NOT_CONFIGURED");
    }

    const rawEnvModel =
      params.modelTier === "main"
        ? process.env.EVA_MODEL_MAIN || orgAiConfig.model
        : process.env.EVA_MODEL_FAST || orgAiConfig.model;
    const modelName = resolveGeminiModel(rawEnvModel);

    const genAI = new GoogleGenerativeAI(apiKey);
    const functionDeclarations = toGeminiFunctionDeclarations(params.tools);

    const model = genAI.getGenerativeModel({
      model: modelName,
      systemInstruction: params.systemInstruction,
      ...(functionDeclarations.length > 0
        ? {
            tools: [{ functionDeclarations }],
            toolConfig: {
              functionCallingConfig: {
                mode: FunctionCallingMode.AUTO,
              },
            },
          }
        : {}),
    });

    const contents = toGeminiContents(params.messages);
    const streamResult = await model.generateContentStream({ contents });

    let fullText = "";
    const toolCalls: EvaLlmToolCall[] = [];

    for await (const chunk of streamResult.stream) {
      const chunkCalls = chunk.functionCalls?.() || [];
      for (const fc of chunkCalls) {
        toolCalls.push({
          name: fc.name,
          args:
            fc.args && typeof fc.args === "object"
              ? (fc.args as Record<string, unknown>)
              : {},
        });
      }

      const deltaText = chunk.text();
      if (deltaText) {
        fullText += deltaText;
        if (toolCalls.length === 0) {
          params.onTextDelta?.(deltaText);
        }
      }
    }

    const finalResponse = await streamResult.response;
    const rawModelParts = finalResponse.candidates?.[0]?.content?.parts;
    if (rawModelParts && rawModelParts.length > 0) {
      const fcParts = rawModelParts.filter((p) => "functionCall" in p && p.functionCall);
      if (fcParts.length > 0) {
        toolCalls.length = 0;
        for (const p of fcParts) {
          const fc = (p as Part & { thoughtSignature?: string }).functionCall!;
          const sig = (p as Part & { thoughtSignature?: string }).thoughtSignature;
          toolCalls.push({
            name: fc.name,
            args:
              fc.args && typeof fc.args === "object"
                ? (fc.args as Record<string, unknown>)
                : {},
            ...(sig ? { thoughtSignature: sig } : {}),
          });
        }
      }
    }
    const usageMeta = finalResponse.usageMetadata;

    return {
      text: fullText,
      toolCalls,
      rawModelParts,
      model: modelName,
      tokenUsage: usageMeta
        ? {
            promptTokens: usageMeta.promptTokenCount,
            completionTokens: usageMeta.candidatesTokenCount,
            totalTokens: usageMeta.totalTokenCount,
            model: modelName,
          }
        : { model: modelName },
    };
  }
}

export function createDefaultEvaLlmProvider(): EvaLlmProvider {
  return new GeminiEvaProvider();
}

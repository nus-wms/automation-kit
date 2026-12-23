interface WmsInput {
  readonly code: string;
  readonly order?: { readonly [key: string]: any };
  readonly copies?: number;
}
declare var input: WmsInput;

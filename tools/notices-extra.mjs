// Apix's own entries for tools/notices.mjs: ONNX Runtime and the libraries it brings, which ort-sys downloads.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export async function native({ crateNamed, download, found, github, nugetTexts }) {
  const ort = found(readFileSync(join(dirname(crateNamed('ort-sys').manifest_path), 'build/download/dist.tsv'), 'utf8'),
    /\/ms@([\d.]+)\//, 'the ONNX Runtime version');
  const source = github(`microsoft/onnxruntime/v${ort}`);
  const dependencies = await download(`${source}/cmake/deps.txt`);
  const protobuf = found(dependencies, /^protobuf;.*\/download\/(v[\d.]+)\//m, 'the protobuf version');
  const directxHeaders = found(dependencies, /^directx_headers;.*\/tags\/(v[\d.]+)\.zip/m, 'the DirectX-Headers version');
  const directml = found(await download(`${source}/packages.config`), /id="Microsoft\.AI\.DirectML" version="([\d.]+)"/, 'the DirectML version');
  const [directmlLicence, directmlNotices] = await nugetTexts('Microsoft.AI.DirectML', directml, ['LICENSE.txt', 'ThirdPartyNotices.txt']);
  return [
    ['ONNX Runtime — MIT License', await download(`${source}/LICENSE`)],
    [`ONNX Runtime — third-party notices\nThe source of each library it names is listed in https://github.com/microsoft/onnxruntime/blob/v${ort}/cmake/deps.txt`,
      await download(`${source}/ThirdPartyNotices.txt`)],
    ['utf8_range, in protobuf — MIT License', await download(github(`protocolbuffers/protobuf/${protobuf}/third_party/utf8_range/LICENSE`))],
    ['DirectX-Headers — MIT License\nWindows only', await download(github(`microsoft/DirectX-Headers/${directxHeaders}/LICENSE`))],
    ['DirectML (DirectML.dll) — Microsoft Software License Terms\nWindows only', directmlLicence],
    ['DirectML (DirectML.dll) — third-party notices\nWindows only', directmlNotices],
  ];
}

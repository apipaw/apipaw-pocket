import { getAddress } from 'ethers/address';
import { keccak256, Signature, SigningKey } from 'ethers/crypto';
import { utf8ToBytes } from './eth';

/**
 * 阶段二十八 P0 · **按需加载**的以太坊密码学层
 * ==========================================
 *
 * 为什么要从 `src/wallet/eth.ts` 里拆出来
 * ---------------------------------------
 * `ethers/crypto` 会把 `@noble/curves`（secp256k1）与 `@noble/hashes`（keccak）
 * 整棵密码学实现拖进 bundle —— 实测约 **44 KB gzip**。
 * 而这些代码**只在真的要验签 / 要 EIP-55 校验和**时才用得上：
 *
 *   · 绝大多数访客从不点「连接钱包」；
 *   · 页面首帧更不需要验签。
 *
 * ⇒ 把它们放进**独立模块**，由调用方 `await import('./ethCrypto')` **动态加载**。
 *    Metro 会把它切成一个**只在运行时按需拉取**的异步 chunk，
 *    于是首屏（entry + `__common`）不再背这份重量。
 *
 * ⚠️ 行为等价性（逐条对齐 ethers v6 内部实现，与拆分前**完全一致**）：
 *   · `hashMessage` = keccak256("\x19Ethereum Signed Message:\n" + len + msg)
 *     —— 与 ethers `hash/index.js` 的 `hashMessage` 逐字节一致；
 *   · 验签 = SigningKey.recoverPublicKey(digest, sig) → keccak256(pub[1:]) 末 20 字节
 *     —— 与 ethers `verifyMessage` → `recoverAddress` 同口径；
 *   · `personal_sign` 参数顺序 [hexMessage, address] —— 与 ethers BrowserProvider
 *     的 `signer.signMessage` 发出的 JSON-RPC 完全一致。
 *
 * ⚠️ 纯函数工具（utf8ToBytes / utf8ToHex / toUnits / encodeErc20Transfer）
 *    仍留在 `eth.ts` —— 它们不依赖 ethers，且被单测直接引用，
 *    拆出去反而会破坏 `e2e/unit-eth-utf8.mjs` 的导入路径。
 */

/** EIP-191 personal_sign 摘要（与 ethers `hashMessage` 逐字节一致） */
export const hashMessage = (message: string): string => {
  const msg = utf8ToBytes(message);
  const prefix = utf8ToBytes(`\x19Ethereum Signed Message:\n${msg.length}`);
  const buf = new Uint8Array(prefix.length + msg.length);
  buf.set(prefix, 0);
  buf.set(msg, prefix.length);
  return keccak256(buf);
};

/**
 * 从 personal_sign 签名里恢复签名者地址（EIP-55 校验和形式）。
 *
 * 与 ethers `verifyMessage` 等价，但只依赖 `ethers/crypto`。
 * 签名非法时抛错（由调用方转成 WalletError）。
 */
export const recoverMessageAddress = (message: string, signature: string): string => {
  const sig = Signature.from(signature);
  const pubKey = SigningKey.recoverPublicKey(hashMessage(message), sig);
  const raw = pubKey.startsWith('0x') ? pubKey.slice(2) : pubKey;
  // 公钥去掉 0x04 前缀后的 64 字节 → keccak256 → 末 20 字节即地址
  const body = raw.slice(2);
  const digest = keccak256(new Uint8Array(body.match(/../g)!.map((h) => parseInt(h, 16))));
  const addr = digest.slice(-40);
  return getAddress(addr);
};

/** EIP-55 校验和地址（ethers `getAddress` 同口径） */
export const checksumAddress = (address: string): string => getAddress(address);

import type { Context, Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";

// 管理员密码配置 - 生产环境请使用环境变量
const ADMIN_PASSWORD = Netlify.env.get("ADMIN_PASSWORD") || "saiyuda";

// QR数据接口
interface QRData {
  image: string;
  timestamp: string;
  uploadedBy?: string;
}

// 验证管理员权限
function verifyAdminAuth(req: Request): boolean {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return false;
  }
  
  const token = authHeader.substring(7);
  return token === ADMIN_PASSWORD;
}

// 验证图片格式和大小
function validateImage(imageData: string): { valid: boolean; error?: string } {
  // 检查是否是有效的Base64格式
  if (!imageData.startsWith('data:image/')) {
    return { valid: false, error: "无效的图片格式" };
  }
  
  // 检查文件大小 (Base64编码后约为原文件的4/3倍)
  const base64Data = imageData.split(',')[1];
  if (!base64Data) {
    return { valid: false, error: "图片数据格式错误" };
  }
  
  const fileSizeBytes = (base64Data.length * 3) / 4;
  const maxSizeBytes = 5 * 1024 * 1024; // 5MB
  
  if (fileSizeBytes > maxSizeBytes) {
    return { valid: false, error: "图片大小不能超过5MB" };
  }
  
  return { valid: true };
}

// 创建响应
function createResponse(data: any, status: number = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-cache"
    }
  });
}

export default async (req: Request, context: Context) => {
  const url = new URL(req.url);
  const method = req.method;
  
  try {
    // 获取Blobs存储实例
    const store = getStore("qr-data");
    
    // GET - 获取当前二维码
    if (method === "GET") {
      try {
        const qrData = await store.get("current-qr", { type: "json" }) as QRData | null;
        
        if (!qrData) {
          return createResponse({
            success: false,
            message: "暂无二维码数据"
          }, 404);
        }
        
        return createResponse({
          success: true,
          data: qrData
        });
      } catch (error) {
        return createResponse({
          success: false,
          message: "获取数据失败"
        }, 500);
      }
    }
    
    // POST - 上传新二维码 (需要管理员权限)
    if (method === "POST") {
      // 验证管理员权限
      if (!verifyAdminAuth(req)) {
        return createResponse({
          success: false,
          message: "未授权访问"
        }, 401);
      }
      
      try {
        const body = await req.json();
        const { image } = body;
        
        if (!image) {
          return createResponse({
            success: false,
            message: "缺少图片数据"
          }, 400);
        }
        
        // 验证图片
        const validation = validateImage(image);
        if (!validation.valid) {
          return createResponse({
            success: false,
            message: validation.error
          }, 400);
        }
        
        // 保存二维码数据
        const qrData: QRData = {
          image: image,
          timestamp: new Date().toISOString(),
          uploadedBy: "admin" // 可以扩展为具体的用户信息
        };
        
        await store.set("current-qr", JSON.stringify(qrData));
        
        return createResponse({
          success: true,
          message: "二维码上传成功",
          data: {
            timestamp: qrData.timestamp
          }
        });
        
      } catch (error) {
        console.error("Upload error:", error);
        return createResponse({
          success: false,
          message: "上传失败，请重试"
        }, 500);
      }
    }
    
    // DELETE - 删除二维码 (需要管理员权限)
    if (method === "DELETE") {
      // 验证管理员权限
      if (!verifyAdminAuth(req)) {
        return createResponse({
          success: false,
          message: "未授权访问"
        }, 401);
      }
      
      try {
        await store.delete("current-qr");
        
        return createResponse({
          success: true,
          message: "二维码已删除"
        });
        
      } catch (error) {
        console.error("Delete error:", error);
        return createResponse({
          success: false,
          message: "删除失败，请重试"
        }, 500);
      }
    }
    
    // 不支持的HTTP方法
    return createResponse({
      success: false,
      message: "不支持的请求方法"
    }, 405);
    
  } catch (error) {
    console.error("API Error:", error);
    return createResponse({
      success: false,
      message: "服务器内部错误"
    }, 500);
  }
};

export const config: Config = {
  path: "/api/qr"
};
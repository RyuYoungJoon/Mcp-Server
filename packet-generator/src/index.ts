#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  CallToolRequest,
  ListToolsRequest,
} from '@modelcontextprotocol/sdk/types.js';
import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';

const execAsync = promisify(exec);

interface PacketField {
  type: string;
  name: string;
}

interface Packet {
  name: string;
  fields: PacketField[];
}

interface CompileResult {
  steps: string[];
  success: boolean;
  error: string | null;
}

const server = new Server(
  {
    name: 'packet-generator',
    version: '1.0.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// Protocol.proto 파일 분석
function analyzeProto(protoPath: string): Packet[] {
  const content = fs.readFileSync(protoPath, 'utf8');
  const packetRegex = /message\s+(\w+)(Req|Ack)\s*\{([^}]*)\}/gs;
  
  const packets: Packet[] = [];
  let match: RegExpExecArray | null;
  
  while ((match = packetRegex.exec(content)) !== null) {
    const packetName = match[1] + match[2];
    const body = match[3];
    
    const fieldRegex = /(\w+)\s+(\w+)\s*=\s*\d+/g;
    const fields: PacketField[] = [];
    let fieldMatch: RegExpExecArray | null;
    
    while ((fieldMatch = fieldRegex.exec(body)) !== null) {
      fields.push({
        type: fieldMatch[1],
        name: fieldMatch[2]
      });
    }
    
    packets.push({
      name: packetName,
      fields: fields
    });
  }
  
  return packets;
}

// Protocol.proto에 패킷 추가
function addPacketToProto(protoPath: string, packetName: string, fields: PacketField[]): void {
  let content = fs.readFileSync(protoPath, 'utf8');
  
  // Req 패킷 생성
  let reqPacket = `\nmessage ${packetName}Req\n{\n`;
  fields.forEach((field, index) => {
    reqPacket += `\t${field.type} ${field.name} = ${index + 1};\n`;
  });
  reqPacket += `}\n`;
  
  // Ack 패킷 생성
  let ackPacket = `\nmessage ${packetName}Ack\n{\n}\n`;
  
  // 파일 끝에 추가
  content += reqPacket + ackPacket;
  
  fs.writeFileSync(protoPath, content, 'utf8');
}

// protoc.exe 실행 및 파일 배포
async function compileAndDeploy(protobufDir: string): Promise<CompileResult> {
  const results: CompileResult = {
    steps: [],
    success: true,
    error: null
  };
  
  try {
    // 1. protoc.exe로 .proto 파일들 컴파일
    results.steps.push('1/5: Protocol Buffer 컴파일 중...');
    
    await execAsync('protoc.exe -I=./ --cpp_out=./ ./Protocol.proto', { cwd: protobufDir });
    await execAsync('protoc.exe -I=./ --cpp_out=./ ./Struct.proto', { cwd: protobufDir });
    await execAsync('protoc.exe -I=./ --cpp_out=./ ./Enum.proto', { cwd: protobufDir });
    
    results.steps.push('✅ Protocol.pb.h/cc, Struct.pb.h/cc, Enum.pb.h/cc 생성 완료');
    
    // 2. GenPackets.exe로 핸들러 생성
    results.steps.push('2/5: 패킷 핸들러 생성 중...');
    
    await execAsync(
      'GenPackets.exe --path=./Protocol.proto --output=ServerPacketHandler --request=Req --ack=Ack',
      { cwd: protobufDir }
    );
    
    await execAsync(
      'GenPackets.exe --path=./Protocol.proto --output=ClientPacketHandler --request=Ack --ack=Req',
      { cwd: protobufDir }
    );
    
    results.steps.push('✅ ServerPacketHandler.h, ClientPacketHandler.h 생성 완료');
    
    // 3. GameServer로 파일 복사
    results.steps.push('3/5: GameServer로 파일 배포 중...');
    
    const gameServerDir = path.join(protobufDir, '../../GameServer');
    const filesToCopyServer = [
      'Enum.pb.h', 'Enum.pb.cc',
      'Struct.pb.h', 'Struct.pb.cc',
      'Protocol.pb.h', 'Protocol.pb.cc',
      'ClientPacketHandler.h'
    ];
    
    filesToCopyServer.forEach(file => {
      const src = path.join(protobufDir, file);
      const dest = path.join(gameServerDir, file);
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, dest);
      }
    });
    
    results.steps.push('✅ GameServer 배포 완료');
    
    // 4. Client로 파일 복사
    results.steps.push('4/5: Client로 파일 배포 중...');
    
    const clientDir = path.join(protobufDir, '../../Client');
    const filesToCopyClient = [
      'Enum.pb.h', 'Enum.pb.cc',
      'Struct.pb.h', 'Struct.pb.cc',
      'Protocol.pb.h', 'Protocol.pb.cc',
      'ServerPacketHandler.h'
    ];
    
    filesToCopyClient.forEach(file => {
      const src = path.join(protobufDir, file);
      const dest = path.join(clientDir, file);
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, dest);
      }
    });
    
    results.steps.push('✅ Client 배포 완료');
    
    // 5. 임시 파일 삭제
    results.steps.push('5/5: 임시 파일 정리 중...');
    
    const tempPatterns = ['.pb.h', '.pb.cc', 'Handler.h'];
    const files = fs.readdirSync(protobufDir);
    
    files.forEach(file => {
      if (tempPatterns.some(pattern => file.endsWith(pattern))) {
        fs.unlinkSync(path.join(protobufDir, file));
      }
    });
    
    results.steps.push('✅ 정리 완료');
    
  } catch (error) {
    results.success = false;
    results.error = error instanceof Error ? error.message : String(error);
    results.steps.push(`❌ 오류 발생: ${results.error}`);
  }
  
  return results;
}

// 도구 목록
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'analyze_proto',
      description: 'Protocol.proto 파일을 분석하여 정의된 패킷 목록과 통계를 반환합니다',
      inputSchema: {
        type: 'object',
        properties: {
          proto_path: {
            type: 'string',
            description: 'Protocol.proto 파일의 절대 경로'
          }
        },
        required: ['proto_path']
      }
    },
    {
      name: 'add_packet',
      description: 'Protocol.proto에 새로운 패킷을 추가합니다',
      inputSchema: {
        type: 'object',
        properties: {
          proto_path: {
            type: 'string',
            description: 'Protocol.proto 파일의 절대 경로'
          },
          packet_name: {
            type: 'string',
            description: '패킷 이름 (접미사 제외, 예: "Combat")'
          },
          fields: {
            type: 'array',
            description: '패킷 필드 목록',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string', description: '필드 이름' },
                type: { type: 'string', description: '필드 타입 (int32, string, bool 등)' }
              },
              required: ['name', 'type']
            }
          }
        },
        required: ['proto_path', 'packet_name', 'fields']
      }
    },
    {
      name: 'compile_and_deploy',
      description: 'protoc.exe 실행, 패킷 핸들러 생성, 파일 배포를 한번에 수행합니다 (GenPackets.bat 대체)',
      inputSchema: {
        type: 'object',
        properties: {
          protobuf_dir: {
            type: 'string',
            description: 'Protobuf 디렉토리 경로 (Protocol.proto가 있는 디렉토리)'
          }
        },
        required: ['protobuf_dir']
      }
    },
    {
      name: 'add_packet_and_generate',
      description: '패킷을 Protocol.proto에 추가하고 컴파일 및 배포까지 자동으로 수행합니다',
      inputSchema: {
        type: 'object',
        properties: {
          proto_path: {
            type: 'string',
            description: 'Protocol.proto 파일의 절대 경로'
          },
          packet_name: {
            type: 'string',
            description: '패킷 이름 (접미사 제외, 예: "Combat")'
          },
          fields: {
            type: 'array',
            description: '패킷 필드 목록',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string', description: '필드 이름' },
                type: { type: 'string', description: '필드 타입 (int32, string, bool 등)' }
              },
              required: ['name', 'type']
            }
          }
        },
        required: ['proto_path', 'packet_name', 'fields']
      }
    }
  ]
}));

// 도구 실행
server.setRequestHandler(CallToolRequestSchema, async (request: CallToolRequest) => {
  try {
    const { name, arguments: args } = request.params;
    
    // args가 undefined인 경우 체크
    if (!args) {
      throw new Error('Arguments are required');
    }
    
    switch (name) {
      case 'analyze_proto': {
        const packets = analyzeProto(args.proto_path as string);
        const reqCount = packets.filter(p => p.name.endsWith('Req')).length;
        const ackCount = packets.filter(p => p.name.endsWith('Ack')).length;
        
        let result = `📊 Protocol Buffer 분석 결과\n\n`;
        result += `총 ${packets.length}개의 패킷 정의\n`;
        result += `- Request 패킷: ${reqCount}개\n`;
        result += `- Ack 패킷: ${ackCount}개\n\n`;
        result += `📋 패킷 목록:\n\n`;
        
        packets.forEach(pkt => {
          const type = pkt.name.endsWith('Req') ? '[REQ]' : '[ACK]';
          result += `${type} ${pkt.name} (${pkt.fields.length}개 필드)\n`;
          pkt.fields.forEach(field => {
            result += `  - ${field.type} ${field.name}\n`;
          });
          result += '\n';
        });
        
        return {
          content: [{ type: 'text', text: result }]
        };
      }
      
      case 'add_packet': {
        addPacketToProto(
          args.proto_path as string,
          args.packet_name as string,
          args.fields as PacketField[]
        );
        
        return {
          content: [{
            type: 'text',
            text: `✅ ${args.packet_name}Req와 ${args.packet_name}Ack 패킷이 Protocol.proto에 추가되었습니다.\n\n⚠️  이제 compile_and_deploy 도구를 실행해서 컴파일 및 배포를 진행하세요.`
          }]
        };
      }
      
      case 'compile_and_deploy': {
        const results = await compileAndDeploy(args.protobuf_dir as string);
        
        let output = results.steps.join('\n');
        
        if (!results.success) {
          output += `\n\n❌ 실패: ${results.error}`;
        } else {
          output += '\n\n🎉 모든 작업이 성공적으로 완료되었습니다!';
        }
        
        return {
          content: [{ type: 'text', text: output }]
        };
      }
      
      case 'add_packet_and_generate': {
        // 1. 패킷 추가
        addPacketToProto(
          args.proto_path as string,
          args.packet_name as string,
          args.fields as PacketField[]
        );
        
        // 2. 컴파일 및 배포
        const protobufDir = path.dirname(args.proto_path as string);
        const results = await compileAndDeploy(protobufDir);
        
        let output = `✅ ${args.packet_name}Req와 ${args.packet_name}Ack 패킷 추가 완료\n\n`;
        output += results.steps.join('\n');
        
        if (!results.success) {
          output += `\n\n❌ 컴파일/배포 실패: ${results.error}`;
        } else {
          output += '\n\n🎉 패킷 추가부터 배포까지 모든 작업이 완료되었습니다!';
        }
        
        return {
          content: [{ type: 'text', text: output }]
        };
      }
      
      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (error) {
    return {
      content: [{
        type: 'text',
        text: `오류 발생: ${error instanceof Error ? error.message : String(error)}`
      }],
      isError: true
    };
  }
});

// 서버 시작
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('Packet Generator MCP Server running on stdio');
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});

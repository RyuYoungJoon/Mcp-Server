#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';

const execAsync = promisify(exec);

const server = new Server(
  {
    name: 'packet-generator-game-server',
    version: '2.0.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// ========================================
// Game Server Mock 데이터
// ========================================

const mockPlayers = [
  { id: 'player_001', name: 'DragonSlayer', level: 85, gold: 125000, exp: 458900, online: true, lastSeen: new Date() },
  { id: 'player_002', name: 'ShadowAssassin', level: 72, gold: 98000, exp: 312000, online: true, lastSeen: new Date() },
  { id: 'player_003', name: 'HolyPaladin', level: 68, gold: 87500, exp: 287600, online: false, lastSeen: new Date(Date.now() - 3600000) },
  { id: 'player_004', name: 'IceWizard', level: 91, gold: 156000, exp: 542100, online: true, lastSeen: new Date() },
  { id: 'player_005', name: 'StormArcher', level: 78, gold: 102000, exp: 389000, online: false, lastSeen: new Date(Date.now() - 7200000) },
];

const mockInventories = {
  'player_001': [
    { itemId: 'sword_legendary_01', name: 'Dragon Slayer Sword', quantity: 1, acquiredAt: '2025-10-15' },
    { itemId: 'potion_health_mega', name: 'Mega Health Potion', quantity: 50, acquiredAt: '2025-10-20' },
    { itemId: 'armor_epic_chest', name: 'Dragon Scale Armor', quantity: 1, acquiredAt: '2025-10-18' },
  ],
  'player_002': [
    { itemId: 'dagger_rare_01', name: 'Shadow Dagger', quantity: 2, acquiredAt: '2025-10-12' },
    { itemId: 'potion_stealth', name: 'Stealth Potion', quantity: 30, acquiredAt: '2025-10-19' },
  ],
};

function generateMockServerStatus() {
  return {
    servers: [
      { id: 'server_001', name: 'Server 1', players: 1248, maxPlayers: 2000, cpu: 45.2, memory: 62.8, status: 'healthy' },
      { id: 'server_002', name: 'Server 2', players: 1876, maxPlayers: 2000, cpu: 68.5, memory: 74.3, status: 'healthy' },
      { id: 'server_003', name: 'Server 3', players: 523, maxPlayers: 2000, cpu: 28.1, memory: 41.2, status: 'healthy' },
    ],
    totalPlayers: 3647,
    timestamp: new Date().toISOString()
  };
}

function generateMockMatchmakingStatus() {
  return {
    queues: [
      { mode: 'Ranked 1v1', waiting: 45, avgWaitTime: '2m 15s' },
      { mode: 'Casual 3v3', waiting: 127, avgWaitTime: '1m 30s' },
      { mode: 'Dungeon Party', waiting: 89, avgWaitTime: '3m 45s' },
    ],
    totalWaiting: 261,
    timestamp: new Date().toISOString()
  };
}

function generateMockNewPlayerStats(days) {
  const stats = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date();
    date.setDate(date.getDate() - i);
    stats.push({
      date: date.toISOString().split('T')[0],
      newPlayers: Math.floor(Math.random() * 200) + 50,
      avgLevel: Math.floor(Math.random() * 15) + 5
    });
  }
  return stats;
}

function generateMockDungeonStats() {
  return [
    { name: 'Dragon\'s Lair', attempts: 4521, clears: 2847, clearRate: 62.9 },
    { name: 'Shadow Temple', attempts: 3892, clears: 3104, clearRate: 79.7 },
    { name: 'Ice Fortress', attempts: 2156, clears: 1034, clearRate: 47.9 },
    { name: 'Fire Cave', attempts: 5643, clears: 4512, clearRate: 79.9 },
  ];
}

function generateMockServerLoad() {
  return {
    overall: {
      cpu: 52.3,
      memory: 68.5,
      network: 45.2,
      status: 'normal'
    },
    warnings: [],
    recommendations: [
      'Server 2가 높은 부하 상태입니다. 신규 플레이어를 다른 서버로 분산하는 것을 권장합니다.',
    ]
  };
}

// Protocol.proto 파일 분석
function analyzeProto(protoPath) {
  const content = fs.readFileSync(protoPath, 'utf8');
  const packetRegex = /message\s+(\w+)(Req|Ack)\s*\{([^}]*)\}/gs;
  
  const packets = [];
  let match;
  
  while ((match = packetRegex.exec(content)) !== null) {
    const packetName = match[1] + match[2];
    const body = match[3];
    
    const fieldRegex = /(\w+)\s+(\w+)\s*=\s*\d+/g;
    const fields = [];
    let fieldMatch;
    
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
function addPacketToProto(protoPath, packetName, fields) {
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
async function compileAndDeploy(protobufDir) {
  const results = {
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
    results.error = error.message;
    results.steps.push(`❌ 오류 발생: ${error.message}`);
  }
  
  return results;
}

// ========================================
// 도구 목록
// ========================================

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    // ==================== Packet Generator Tools ====================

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
    },
    // ==================== Game Server Management Tools ====================
    {
      name: 'get_player_info',
      description: '플레이어의 상세 정보를 DB에서 조회합니다 (레벨, 골드, 경험치, 접속 상태 등)',
      inputSchema: {
        type: 'object',
        properties: {
          player_id: {
            type: 'string',
            description: '플레이어 ID'
          }
        },
        required: ['player_id']
      }
    },
    {
      name: 'get_player_inventory',
      description: '플레이어의 인벤토리를 조회합니다 (보유 아이템, 수량, 획득 시간 등)',
      inputSchema: {
        type: 'object',
        properties: {
          player_id: {
            type: 'string',
            description: '플레이어 ID'
          }
        },
        required: ['player_id']
      }
    },
    {
      name: 'check_player_online',
      description: '플레이어가 현재 접속 중인지 실시간으로 확인합니다',
      inputSchema: {
        type: 'object',
        properties: {
          player_id: {
            type: 'string',
            description: '플레이어 ID'
          }
        },
        required: ['player_id']
      }
    },
    {
      name: 'get_top_players',
      description: '레벨 순위 상위 플레이어 목록을 조회합니다',
      inputSchema: {
        type: 'object',
        properties: {
          limit: {
            type: 'number',
            description: '조회할 플레이어 수 (기본값: 10)',
            default: 10
          }
        }
      }
    },
    {
      name: 'get_server_status',
      description: '실시간 서버 상태를 조회합니다 (동접자 수, CPU, 메모리, 서버별 부하)',
      inputSchema: {
        type: 'object',
        properties: {}
      }
    },
    {
      name: 'get_matchmaking_status',
      description: '매치메이킹 대기열 상태를 조회합니다 (대기 중인 플레이어 수)',
      inputSchema: {
        type: 'object',
        properties: {}
      }
    },
    {
      name: 'get_new_player_stats',
      description: '신규 유저 가입 추이를 분석합니다 (날짜별 신규 가입자 수, 평균 레벨)',
      inputSchema: {
        type: 'object',
        properties: {
          days: {
            type: 'number',
            description: '조회할 기간 (일 단위, 기본값: 7)',
            default: 7
          }
        }
      }
    },
    {
      name: 'get_dungeon_clear_rates',
      description: '던전 클리어율을 분석합니다 (던전별 시도/성공 횟수, 클리어율)',
      inputSchema: {
        type: 'object',
        properties: {}
      }
    },
    {
      name: 'get_server_load',
      description: '서버 부하 상태를 모니터링하고 경고를 제공합니다',
      inputSchema: {
        type: 'object',
        properties: {}
      }
    }
  ]
}));

// ========================================
// 도구 실행
// ========================================

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  try {
    const { name, arguments: args } = request.params;
    
    switch (name) {
      // ==================== Packet Generator Tools ====================

      case 'analyze_proto': {
        const packets = analyzeProto(args.proto_path);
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
        addPacketToProto(args.proto_path, args.packet_name, args.fields);
        
        return {
          content: [{
            type: 'text',
            text: `✅ ${args.packet_name}Req와 ${args.packet_name}Ack 패킷이 Protocol.proto에 추가되었습니다.\n\n⚠️  이제 compile_and_deploy 도구를 실행해서 컴파일 및 배포를 진행하세요.`
          }]
        };
      }
      
      case 'compile_and_deploy': {
        const results = await compileAndDeploy(args.protobuf_dir);
        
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
        addPacketToProto(args.proto_path, args.packet_name, args.fields);
        
        // 2. 컴파일 및 배포
        const protobufDir = path.dirname(args.proto_path);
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
      
      // ==================== Game Server Management Tools ====================
      
      case 'get_player_info': {
        const player = mockPlayers.find(p => p.id === args.player_id);
        
        if (!player) {
          return {
            content: [{
              type: 'text',
              text: `❌ 플레이어를 찾을 수 없습니다: ${args.player_id}`
            }],
            isError: true
          };
        }
        
        let result = `🎮 플레이어 정보\n\n`;
        result += `👤 이름: ${player.name}\n`;
        result += `🆔 ID: ${player.id}\n`;
        result += `📊 레벨: ${player.level}\n`;
        result += `💰 골드: ${player.gold.toLocaleString()}\n`;
        result += `⭐ 경험치: ${player.exp.toLocaleString()}\n`;
        result += `🌐 접속 상태: ${player.online ? '온라인 🟢' : '오프라인 🔴'}\n`;
        result += `🕐 마지막 접속: ${player.lastSeen.toLocaleString()}\n`;
        
        return {
          content: [{ type: 'text', text: result }]
        };
      }
      
      case 'get_player_inventory': {
        const inventory = mockInventories[args.player_id];
        
        if (!inventory) {
          return {
            content: [{
              type: 'text',
              text: `❌ 인벤토리를 찾을 수 없습니다: ${args.player_id}`
            }],
            isError: true
          };
        }
        
        let result = `🎒 플레이어 인벤토리 (${args.player_id})\n\n`;
        result += `총 ${inventory.length}개의 아이템:\n\n`;
        
        inventory.forEach((item, idx) => {
          result += `${idx + 1}. ${item.name}\n`;
          result += `   - ID: ${item.itemId}\n`;
          result += `   - 수량: ${item.quantity}\n`;
          result += `   - 획득일: ${item.acquiredAt}\n\n`;
        });
        
        return {
          content: [{ type: 'text', text: result }]
        };
      }
      
      case 'check_player_online': {
        const player = mockPlayers.find(p => p.id === args.player_id);
        
        if (!player) {
          return {
            content: [{
              type: 'text',
              text: `❌ 플레이어를 찾을 수 없습니다: ${args.player_id}`
            }],
            isError: true
          };
        }
        
        const status = player.online ? '🟢 온라인' : '🔴 오프라인';
        const result = `접속 상태 확인\n\n플레이어: ${player.name} (${player.id})\n상태: ${status}\n마지막 접속: ${player.lastSeen.toLocaleString()}`;
        
        return {
          content: [{ type: 'text', text: result }]
        };
      }
      
      case 'get_top_players': {
        const limit = args.limit || 10;
        const sortedPlayers = [...mockPlayers].sort((a, b) => b.level - a.level).slice(0, limit);
        
        let result = `🏆 레벨 순위 TOP ${limit}\n\n`;
        
        sortedPlayers.forEach((player, idx) => {
          const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `${idx + 1}.`;
          const onlineStatus = player.online ? '🟢' : '🔴';
          result += `${medal} Lv.${player.level} ${player.name} ${onlineStatus}\n`;
          result += `   💰 ${player.gold.toLocaleString()} Gold | ⭐ ${player.exp.toLocaleString()} EXP\n\n`;
        });
        
        return {
          content: [{ type: 'text', text: result }]
        };
      }
      
      case 'get_server_status': {
        const status = generateMockServerStatus();
        
        let result = `🖥️ 서버 상태 모니터링\n\n`;
        result += `총 동접자 수: ${status.totalPlayers.toLocaleString()}명\n`;
        result += `조회 시각: ${new Date(status.timestamp).toLocaleString()}\n\n`;
        result += `서버별 상태:\n\n`;
        
        status.servers.forEach(server => {
          result += `[${server.name}] ${server.status === 'healthy' ? '✅' : '⚠️'}\n`;
          result += `  👥 ${server.players}/${server.maxPlayers} (${Math.round(server.players/server.maxPlayers*100)}%)\n`;
          result += `  💻 CPU: ${server.cpu}% | 🧠 Memory: ${server.memory}%\n\n`;
        });
        
        return {
          content: [{ type: 'text', text: result }]
        };
      }
      
      case 'get_matchmaking_status': {
        const status = generateMockMatchmakingStatus();
        
        let result = `⚔️ 매치메이킹 대기열 상태\n\n`;
        result += `총 대기 중: ${status.totalWaiting}명\n`;
        result += `조회 시각: ${new Date(status.timestamp).toLocaleString()}\n\n`;
        
        status.queues.forEach(queue => {
          result += `[${queue.mode}]\n`;
          result += `  대기: ${queue.waiting}명 | 평균 대기시간: ${queue.avgWaitTime}\n\n`;
        });
        
        return {
          content: [{ type: 'text', text: result }]
        };
      }
      
      case 'get_new_player_stats': {
        const days = args.days || 7;
        const stats = generateMockNewPlayerStats(days);
        
        let result = `📈 신규 유저 가입 추이 (최근 ${days}일)\n\n`;
        
        stats.forEach(stat => {
          result += `${stat.date}: ${stat.newPlayers}명 (평균 레벨: ${stat.avgLevel})\n`;
        });
        
        const totalNew = stats.reduce((sum, s) => sum + s.newPlayers, 0);
        const avgPerDay = Math.round(totalNew / days);
        
        result += `\n총 신규 가입: ${totalNew}명\n`;
        result += `일평균 가입: ${avgPerDay}명\n`;
        
        return {
          content: [{ type: 'text', text: result }]
        };
      }
      
      case 'get_dungeon_clear_rates': {
        const dungeons = generateMockDungeonStats();
        
        let result = `🏰 던전 클리어율 분석\n\n`;
        
        dungeons.forEach(dungeon => {
          result += `[${dungeon.name}]\n`;
          result += `  시도: ${dungeon.attempts.toLocaleString()}회\n`;
          result += `  성공: ${dungeon.clears.toLocaleString()}회\n`;
          result += `  클리어율: ${dungeon.clearRate}%\n\n`;
        });
        
        return {
          content: [{ type: 'text', text: result }]
        };
      }
      
      case 'get_server_load': {
        const load = generateMockServerLoad();
        
        let result = `📊 서버 부하 모니터링\n\n`;
        result += `전체 상태: ${load.overall.status === 'normal' ? '정상 ✅' : '경고 ⚠️'}\n\n`;
        result += `리소스 사용률:\n`;
        result += `  💻 CPU: ${load.overall.cpu}%\n`;
        result += `  🧠 Memory: ${load.overall.memory}%\n`;
        result += `  🌐 Network: ${load.overall.network}%\n\n`;
        
        if (load.warnings.length > 0) {
          result += `⚠️ 경고:\n`;
          load.warnings.forEach(w => result += `  - ${w}\n`);
          result += `\n`;
        }
        
        if (load.recommendations.length > 0) {
          result += `💡 권장사항:\n`;
          load.recommendations.forEach(r => result += `  - ${r}\n`);
        }
        
        return {
          content: [{ type: 'text', text: result }]
        };
      }
      
      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (error) {
    return {
      content: [{
        type: 'text',
        text: `오류 발생: ${error.message}`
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

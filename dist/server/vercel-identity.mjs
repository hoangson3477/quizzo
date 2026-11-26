import { createRemoteJWKSet, decodeJwt, jwtVerify } from 'jose';
import { GameError } from './errors.mjs';
export const vercelTrust={team:'lths110311-7256s-projects',teamId:'team_9JvHnjtWcnJJSF1rnuD2uAqH',project:'quizzo',projectId:'prj_bhpBq9OTFKZF6CsTH8L4FGTkPDYE'};
const issuers=['https://oidc.vercel.com','https://oidc.vercel.com/'+vercelTrust.team];
const resolvers=new Map(issuers.map(issuer=>[issuer,createRemoteJWKSet(new URL(issuer+'/.well-known/jwks'))]));
export async function requireVercelIdentity(token,resolveKey){
 try{
  if(typeof token!=='string'||token.length>8000||!token)throw new Error();
  const unverified=decodeJwt(token);if(!issuers.includes(unverified.iss))throw new Error();
  const {payload}=await jwtVerify(token,resolveKey||resolvers.get(unverified.iss),{issuer:unverified.iss,audience:'https://vercel.com/'+vercelTrust.team,algorithms:['RS256'],requiredClaims:['exp','iat','nbf','project_id','owner_id','environment'],clockTolerance:5,maxTokenAge:'13h'});
  if(payload.project_id!==vercelTrust.projectId||payload.owner_id!==vercelTrust.teamId||!['production','preview','development'].includes(payload.environment)||payload.sub!==`owner:${vercelTrust.team}:project:${vercelTrust.project}:environment:${payload.environment}`)throw new Error();
  return payload;
 }catch{throw new GameError('Chỉ máy chủ Quizzo được gọi thao tác AI nội bộ.',403,'INTERNAL_ONLY');}
}

/** Local D99 reference playtest entry point. No authoritative export is printed. */
import {createInterface} from "node:readline";
import {RuinSession,type RuinChoice,type RuinView} from "./ruin.js";
const game=new RuinSession();
function show(v:RuinView):void{
 console.log("\n"+v.message);
 console.log("Time: "+v.timeSeconds+" s / "+v.deadlineSeconds+" s");
 console.log(v.resources.map(r=>r.id+": "+r.balance+"/"+r.capacity).join(" | "));
 if(v.options.length)for(const [i,o] of v.options.entries())console.log((i+1)+". "+o.label);
 else console.log("Outcome: "+v.outcome+" | XP: "+v.awardXp);
}
console.log("Arcane RPG Toolkit: Collapsing Ruin (synthetic demo)");
show(game.view());
const rl=createInterface({input:process.stdin,output:process.stdout,terminal:process.stdin.isTTY??false});
if(process.stdin.isTTY)rl.prompt();
for await(const line of rl){
 const v=game.view(),answer=line.trim();
 if(answer==="quit"||answer==="exit")break;
 const chosen=v.options.find(o=>o.id===answer)??v.options[Number(answer)-1];
 if(!chosen){console.log("Choose a listed number or ID, or quit.");if(process.stdin.isTTY)rl.prompt();continue;}
 const next=game.choose(chosen.id as RuinChoice);show(next);if(next.outcome!=="in-progress")break;
 if(process.stdin.isTTY)rl.prompt();
}
rl.close();

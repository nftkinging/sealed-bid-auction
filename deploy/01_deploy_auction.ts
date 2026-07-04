import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

// This matches the Zama Hardhat template's deploy style: files in deploy/ are
// picked up automatically by `npx hardhat deploy --network <net>`.
const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy } = hre.deployments;

  // Constructor args: (string title, uint256 durationSeconds)
  // 3600 = 1 hour of open bidding. Shorten to e.g. 600 (10 min) for a fast demo.
  const TITLE = "Confidential Procurement Round #1";
  const DURATION_SECONDS = 3600;

  const deployed = await deploy("SealedBidAuction", {
    from: deployer,
    args: [TITLE, DURATION_SECONDS],
    log: true,
  });

  console.log(`\n✅ SealedBidAuction deployed at: ${deployed.address}`);
  console.log(`   Title:    ${TITLE}`);
  console.log(`   Duration: ${DURATION_SECONDS}s`);
  console.log(`\n   Save this address — your frontend will need it.\n`);
};

export default func;
func.id = "deploy_sealed_bid_auction";
func.tags = ["SealedBidAuction"];

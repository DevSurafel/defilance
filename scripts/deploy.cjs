// Deploy DeFiLanceEscrow to Polygon Amoy.
//   npx hardhat run scripts/deploy.cjs --network polygonAmoy
// Reads PLATFORM_WALLET and (optionally) ARBITRATOR_WALLET from .env.
require("dotenv").config();
const hre = require("hardhat");

async function main() {
    const [deployer] = await hre.ethers.getSigners();
    if (!deployer) {
        throw new Error("No deployer account. Set DEPLOYER_PRIVATE_KEY in .env");
    }

    // The constructor takes the wallet that receives platform fees.
    // (Earlier versions of this script passed the USDC token address here by mistake.)
    const platformWallet = process.env.PLATFORM_WALLET || deployer.address;
    if (!hre.ethers.isAddress(platformWallet)) {
        throw new Error(`PLATFORM_WALLET is not a valid address: ${platformWallet}`);
    }

    console.log(`Deploying DeFiLanceEscrow to ${hre.network.name}...`);
    console.log("Deployer:       ", deployer.address);
    console.log("Platform wallet:", platformWallet);

    const escrow = await hre.ethers.deployContract("DeFiLanceEscrow", [platformWallet]);
    await escrow.waitForDeployment();
    const address = await escrow.getAddress();
    console.log("DeFiLanceEscrow deployed to:", address);

    if (hre.network.name !== "hardhat") {
        console.log("\nWaiting for block confirmations...");
        await escrow.deploymentTransaction().wait(6);
    }

    const arbitrator = process.env.ARBITRATOR_WALLET;
    if (arbitrator) {
        console.log("\nSetting arbitrator wallet:", arbitrator);
        const tx = await escrow.setArbitrator(arbitrator, true);
        await tx.wait();
        console.log("Arbitrator wallet set.");
    }

    console.log("\n=== DEPLOYMENT COMPLETE ===");
    console.log("1. Frontend .env:");
    console.log(`   VITE_ESCROW_CONTRACT_ADDRESS="${address}"`);
    console.log("2. Supabase edge function secret:");
    console.log(`   supabase secrets set CONTRACT_ADDRESS=${address}`);
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
